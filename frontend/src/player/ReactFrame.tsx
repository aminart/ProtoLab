/**
 * Un composant React importé, affiché à la place des calques Figma. Son code ne s'exécute jamais dans
 * la page de ProtoLab : il tourne dans un cadre isolé (iframe « sandbox » sans accès à la page, à
 * l'API locale ni au réseau), qui reçoit ses propriétés et renvoie sa taille, les clics et la saisie.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import reactCode from "../../node_modules/react/umd/react.production.min.js?raw";
import domCode from "../../node_modules/react-dom/umd/react-dom.production.min.js?raw";
import roboto400 from "@fontsource/roboto/files/roboto-latin-400-normal.woff2?inline";
import roboto500 from "@fontsource/roboto/files/roboto-latin-500-normal.woff2?inline";
import roboto700 from "@fontsource/roboto/files/roboto-latin-700-normal.woff2?inline";
import { pressEnd, pressStart } from "./press";
import type { ReactBundle } from "./types";

export type PropValue = string | number | boolean;

export interface FrameClick {
  /** Where, on the page. */
  x: number;
  y: number;
  /** In a field, or on its label. */
  field: boolean;
  /** The text of the control clicked inside the component. */
  label: string;
}

/** Room around the component for its shadow and its focus ring. */
const PAD = 4;
const EXTENSIONS = ["", ".tsx", ".ts", ".jsx", ".js", ".mjs", "/index.tsx", "/index.ts", "/index.jsx", "/index.js"];
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

/** Placed in a <script>: nothing in the code can end the tag. */
const inScript = (code: string): string => code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const inStyle = (code: string): string => code.replace(/<\/(style)/gi, "<\\/$1");

/** Where the files of the design system sit among those of a project (backend/react_components.py). */
export const SHARED = "@design-system/";
const samePlace = (one: string, other: string) => one.startsWith(SHARED) === other.startsWith(SHARED);

/** The file an import leads to, among the imported ones: relative, or an alias (« @/ui/button »).
 * The design system and the project have their own files: neither leads to those of the other. */
export function resolveImport(from: string, wanted: string, all: Record<string, unknown>): string | null {
  const root = from.startsWith(SHARED) ? SHARED : "";
  const files = Object.fromEntries(Object.entries(all).filter(([path]) => samePlace(path, from)));
  const known = (path: string) => EXTENSIONS.map((extension) => path + extension).find((candidate) => candidate in files) ?? null;
  if (wanted.startsWith(".")) {
    const parts = from.split("/").slice(0, -1);
    for (const part of wanted.split("/")) {
      if (part === "..") parts.pop();
      else if (part !== "." && part) parts.push(part);
    }
    return known(parts.join("/"));
  }
  const alias = /^(?:@|~|src)\/(.+)$/.exec(wanted)?.[1];
  if (!alias) return null;
  const direct = known(root + alias) ?? known(`${root}src/${alias}`);
  if (direct) return direct;
  const paths = Object.keys(files).sort((a, b) => a.length - b.length);
  return paths.find((path) => EXTENSIONS.some((extension) => path.endsWith(`/${alias}${extension}`))) ?? null;
}

/** The code run in the frame. No dependency on the page: it only talks by messages. */
const RUNTIME = `
(function(){
  var defs = {}, cache = {}, R = window.React;
  var send = function(message){ message.protolab = true; window.parent.postMessage(message, "*"); };
  window.process = { env: { NODE_ENV: "production" } };
  window.__def = function(path, run){ defs[path] = run; };
  window.addEventListener("error", function(event){ send({ type: "error", message: event.message || "Erreur" }); });
  var jsx = function(type, props, key){ return R.createElement(type, key === undefined ? props : Object.assign({}, props, { key: key })); };
  var names = function(){
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      var item = arguments[i];
      if (!item) continue;
      if (Array.isArray(item)) out.push(names.apply(null, item));
      else if (typeof item === "object") { for (var key in item) if (item[key]) out.push(key); }
      else out.push(item);
    }
    return out.filter(Boolean).join(" ");
  };
  names.default = names; names.clsx = names; names.__esModule = true;
  var packages = {
    "react": R, "react-dom": window.ReactDOM, "react-dom/client": window.ReactDOM,
    "react/jsx-runtime": { jsx: jsx, jsxs: jsx, Fragment: R.Fragment }, "react/jsx-dev-runtime": { jsxDEV: jsx, Fragment: R.Fragment },
    "clsx": names, "classnames": names
  };
  var classes = new Proxy({}, { get: function(_, name){ return name === "__esModule" ? true : name === "default" ? classes : String(name); } });
  function load(path){
    if (cache[path]) return cache[path].exports;
    if (/\\.css$/i.test(path)) return classes;
    if (!defs[path]) throw new Error("« " + path + " » n'a pas pu être lu.");
    var module = cache[path] = { exports: {} };
    defs[path].call(window, function(name){
      var target = (window.__imports[path] || {})[name];
      if (target) return load(target);
      if (packages[name]) return packages[name];
      if (/\\.(css|scss|sass|less)$/i.test(name)) return classes;
      if (/\\.(svg|png|jpe?g|gif|webp|avif)$/i.test(name)) return "";
      throw new Error(/^[.@~]\\/|^\\.\\./.test(name) ? "Fichier manquant : « " + name + " ». Importez-le aussi." : "Le paquet « " + name + " » n'est pas disponible ici. Importez une version construite (bundle) qui le contient.");
    }, module, module.exports);
    return module.exports;
  }
  window.__start = function(file, name){
    var host = document.getElementById("root"), root = null, Wanted, value, last = "", broken = false, secret = false, labelClick = 0;
    var fail = function(error){ broken = true; send({ type: "error", message: String((error && error.message) || error) }); };
    class Boundary extends R.Component {
      constructor(props){ super(props); this.state = { failed: false }; }
      static getDerivedStateFromError(){ return { failed: true }; }
      componentDidCatch(error){ fail(error); }
      componentDidUpdate(before){ if (this.state.failed && before.children !== this.props.children) this.setState({ failed: false }); }
      render(){ return this.state.failed ? null : this.props.children; }
    }
    var measure = function(){
      if (broken) return;
      var box = host.getBoundingClientRect(), key = box.width + "x" + box.height;
      if (key !== last) { last = key; send({ type: "size", width: box.width, height: box.height }); }
    };
    var fields = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select";
    var fill = function(){
      var field = host.querySelector(fields);
      if (secret && field && field.tagName === "INPUT") field.type = "password";
      if (value === undefined || value === null) return;
      if (!field || field === document.activeElement || field.value === value || field.type === "file") return;
      var type = field.tagName === "TEXTAREA" ? HTMLTextAreaElement : field.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(type.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    try {
      var exported = load(file);
      Wanted = name === "default" ? (exported && exported.default) || exported : exported[name];
      if (!Wanted || (typeof Wanted !== "function" && !Wanted.$$typeof)) throw new Error("Le composant n'est pas exporté par ce fichier.");
    } catch (error) { return fail(error); }
    window.addEventListener("message", function(event){
      if (event.source !== window.parent || !event.data || event.data.type !== "props") return;
      document.body.className = event.data.mode;
      value = event.data.value; secret = event.data.secret; broken = false; last = "";
      if (!root) { root = window.ReactDOM.createRoot(host); new ResizeObserver(measure).observe(host); }
      root.render(R.createElement(Boundary, null, R.createElement(Wanted, event.data.props)));
      requestAnimationFrame(function(){ fill(); measure(); });
    });
    // Listened to before the component, which may stop its own events.
    window.addEventListener("click", function(event){
      var control = event.target.closest && event.target.closest("button, a, [role=button], label");
      if (event.target.closest && event.target.closest("a")) event.preventDefault();
      // The browser clicks the field of a <label> by itself: one click, not two.
      var labelled = event.target.closest && event.target.closest("label"), now = Date.now();
      if (event.target.matches && event.target.matches("input, textarea, select") && now - labelClick < 50) return;
      labelClick = labelled ? now : 0;
      var field = Boolean(event.target.matches && event.target.matches(fields)) || Boolean(labelled && labelled.control && labelled.control.matches(fields));
      send({ type: "click", field: field, x: event.clientX / window.innerWidth, y: event.clientY / window.innerHeight, label: ((control && control.textContent) || "").trim().slice(0, 200) });
    }, true);
    var typed = function(event){ if (event.isTrusted && event.target.matches && event.target.matches(fields)) { value = event.target.value; send({ type: "input", value: value }); } };
    window.addEventListener("input", typed, true);
    window.addEventListener("focusout", function(event){ if (event.target.matches && event.target.matches(fields)) send({ type: "blur" }); }, true);
    window.addEventListener("pointerdown", function(){ send({ type: "press" }); }, true);
    ["pointerup", "pointercancel", "contextmenu"].forEach(function(name){ window.addEventListener(name, function(){ send({ type: "release" }); }, true); });
    window.addEventListener("submit", function(event){ event.preventDefault(); }, true);
    send({ type: "ready" });
  };
})();`;

const documents = new WeakMap<ReactBundle, Map<string, string>>();

/** The page of the frame: React, the files the component needs, its styles. */
export function frameDocument(bundle: ReactBundle, componentId: string, font: string): string | null {
  const component = bundle.components[componentId];
  if (!component) return null;
  let cached = documents.get(bundle);
  if (!cached) documents.set(bundle, (cached = new Map()));
  const ready = cached.get(componentId + font);
  if (ready) return ready;
  const { files } = bundle;
  const imports: Record<string, Record<string, string>> = {};
  const importsOf = (path: string): Record<string, string> => {
    if (imports[path]) return imports[path];
    const found: Record<string, string> = {};
    if (!/\.css$/i.test(path)) {
      for (const match of files[path].matchAll(/\brequire\(\s*(['"])(.+?)\1\s*\)/g)) {
        const target = resolveImport(path, match[2], files);
        if (target) found[match[2]] = target;
      }
    }
    return (imports[path] = found);
  };
  const needed = new Set<string>();
  const visit = (path: string) => {
    if (needed.has(path) || !(path in files)) return;
    needed.add(path);
    Object.values(importsOf(path)).forEach(visit);
  };
  visit(component.file);
  // A style sheet no file imports is a global one (tokens, reset): it applies to all those of the same place.
  const imported = new Set(Object.keys(files).flatMap((path) => Object.values(importsOf(path))));
  const sheets = Object.keys(files).filter((path) => /\.css$/i.test(path) && samePlace(path, component.file) && (needed.has(path) || !imported.has(path)));
  const scripts = [...needed].filter((path) => !/\.css$/i.test(path));
  const used = Object.fromEntries(scripts.map((path) => [path, imports[path]]));
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>${[["400", roboto400], ["500", roboto500], ["700", roboto700]].map(([weight, url]) => `@font-face{font-family:Roboto;font-weight:${weight};src:url(${url}) format("woff2")}`).join("")}
html,body{margin:0;background:transparent;overflow:hidden}body{padding:${PAD}px;box-sizing:border-box;height:100vh;font-family:${inStyle(font).replace(/[<>{};]/g, "")}}
#root{display:flex;flex-direction:column;width:100%}.hug #root{width:max-content}.tall #root{height:100%}.tall #root>*{flex:1}</style>
${sheets.map((path) => `<style>${inStyle(files[path])}</style>`).join("\n")}</head><body><div id="root"></div>
<script>${inScript(reactCode)}</script><script>${inScript(domCode)}</script><script>${RUNTIME}</script><script>window.__imports=${json(used)}</script>
${scripts.map((path) => `<script>__def(${json(path)},function(require,module,exports){${inScript(files[path])}\n})</script>`).join("\n")}
<script>__start(${json(component.file)},${json(component.export)})</script></body></html>`;
  cached.set(componentId + font, html);
  return html;
}

export default function ReactFrame({ bundle, component, props, value, secret = false, hug = false, tall = false, font, still = false, fallback, onClick, onInput, onBlur, onError }: {
  bundle: ReactBundle;
  component: string;
  props: Record<string, PropValue>;
  /** What was typed in the field (a component used as a field). */
  value?: string;
  /** A password: hidden as it is typed. */
  secret?: boolean;
  /** As wide as its content; else as wide as its place. */
  hug?: boolean;
  /** As high as its place; else as high as its content. */
  tall?: boolean;
  font: string;
  /** In the editor: a click selects the element, it does not reach the component. */
  still?: boolean;
  /** The Figma layers, shown until the component is there, and if it fails. */
  fallback: ReactNode;
  onClick?: (click: FrameClick, element: HTMLElement) => void;
  onInput?: (value: string) => void;
  onBlur?: () => void;
  onError?: (message: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const html = useMemo(() => frameDocument(bundle, component, font), [bundle, component, font]);
  const message = JSON.stringify({ type: "props", props, value, secret, mode: `${hug ? "hug" : ""}${tall ? " tall" : ""}`.trim() });
  const latest = useRef({ message, onClick, onInput, onBlur, onError });
  latest.current = { message, onClick, onInput, onBlur, onError };

  useEffect(() => {
    setSize(null);
    setError(null);
    const listen = (event: MessageEvent) => {
      const target = frame.current;
      const data = event.data as { protolab?: boolean; type?: string; width?: number; height?: number; x?: number; y?: number; field?: boolean; label?: string; value?: string; message?: string } | null;
      if (!target || event.source !== target.contentWindow || !data?.protolab) return;
      if (data.type === "ready") target.contentWindow?.postMessage(JSON.parse(latest.current.message), "*");
      else if (data.type === "size") {
        const width = Math.min(Math.max(Number(data.width) || 0, 0), 6000);
        const height = Math.min(Math.max(Number(data.height) || 0, 0), 12000);
        setSize({ width, height });
        setError(null);
      } else if (data.type === "click") {
        const box = target.getBoundingClientRect();
        latest.current.onClick?.({ x: box.left + (Number(data.x) || 0) * box.width, y: box.top + (Number(data.y) || 0) * box.height, field: data.field === true, label: String(data.label ?? "") }, target.parentElement!);
      } else if (data.type === "input") latest.current.onInput?.(String(data.value ?? "").slice(0, 5000));
      else if (data.type === "blur") latest.current.onBlur?.();
      else if (data.type === "press") pressStart();
      else if (data.type === "release") pressEnd();
      else if (data.type === "error") {
        const text = String(data.message ?? "Erreur").slice(0, 300);
        setError(text);
        latest.current.onError?.(text);
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [html]);

  useEffect(() => {
    frame.current?.contentWindow?.postMessage(JSON.parse(message), "*");
  }, [message]);

  const shown = size !== null && !error;
  const box: CSSProperties = shown ? { width: hug ? Math.ceil(size.width) : "100%", height: tall ? "100%" : Math.ceil(size.height) } : { width: hug ? undefined : "100%", height: tall ? "100%" : undefined };
  return (
    <div style={{ position: "relative", minWidth: 0, ...box }} data-pl-react={error ? "error" : shown ? "ready" : "loading"}>
      {!shown && fallback}
      {error && still && (
        <div role="alert" style={{ color: "#B42318", background: "#FEF3F2", font: `500 12px/16px ${font}`, padding: "6px 8px", borderRadius: 6, marginTop: 4 }}>{error}</div>
      )}
      {html && (
        <iframe
          ref={frame}
          title={bundle.components[component]?.name ?? "Composant React"}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={html}
          tabIndex={still ? -1 : undefined}
          style={{
            position: "absolute", left: -PAD, top: -PAD, width: `calc(100% + ${2 * PAD}px)`, height: `calc(100% + ${2 * PAD}px)`, border: 0, background: "transparent", colorScheme: "light",
            ...(shown ? {} : { opacity: 0, pointerEvents: "none" as const }), ...(still ? { pointerEvents: "none" as const } : {}),
          }}
        />
      )}
    </div>
  );
}
