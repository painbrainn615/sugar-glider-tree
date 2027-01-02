#!/usr/bin/env python3
"""Build a single-file playable HTML for Sugar Glider Tree.

Owned by Agent C (QA and packaging). Reads the repo source (index.html, src/**,
assets/**) and writes dist/sugar_glider_tree.html: one HTML file that runs when
opened with file:// (double-click), with no server and no network.

What it does:
  1. Bundles src/main.js with esbuild (IIFE, no import map needed).
     - "three" and "three/addons/*" resolve to the locally installed npm copy
       (tools/node_modules/three@0.170.0) so Three.js is bundled into the file.
     - Any other bare package resolves from tools/node_modules, repo
       node_modules or a temporary install directory.
     - Assets imported by JS (new URL('./x', import.meta.url), imports with
       asset loaders) are emitted and inlined as data: URIs.
  2. Inlines every local stylesheet as <style>, with local url(...) assets
     converted to data: URIs.
  3. Replaces the local module <script src> with the inline bundle.
  4. Removes the import map (not needed after bundling).
  5. Inlines local src/href attributes on any remaining tags (img, audio...).

Nothing in src/**, index.html or the docs is modified.

Usage:
  python3 tools/build_single.py [--out dist/sugar_glider_tree.html] [--no-minify]
"""
from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
REPO = TOOLS_DIR.parent
DEFAULT_OUT = REPO / "dist" / "sugar_glider_tree.html"
THREE_VERSION = "0.170.0"
MIME = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
    ".m4a": "audio/mp4", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json",
    ".bin": "application/octet-stream", ".woff": "font/woff",
    ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
    ".hdr": "application/octet-stream", ".exr": "application/octet-stream",
    ".json": "application/json", ".txt": "text/plain",
}


def run(cmd, cwd=None, check=True):
    p = subprocess.run(cmd, cwd=cwd, text=True, capture_output=True)
    if check and p.returncode != 0:
        sys.stderr.write(p.stdout)
        sys.stderr.write(p.stderr)
        raise SystemExit(f"command failed ({p.returncode}): {' '.join(map(str, cmd))}")
    return p


def ensure_deps():
    """Install esbuild, three and playwright's deps into tools/node_modules if missing."""
    nm = TOOLS_DIR / "node_modules"
    pkg_file = TOOLS_DIR / "package.json"
    pkg = json.loads(pkg_file.read_text())
    deps = pkg.setdefault("dependencies", {})
    changed = False
    want = {"esbuild": "0.24.0", "three": THREE_VERSION}
    for name, ver in want.items():
        if deps.get(name) != ver:
            deps[name] = ver
            changed = True
    if changed:
        pkg_file.write_text(json.dumps(pkg, indent=2) + "\n")
    missing = [n for n in ("esbuild", "three") if not (nm / n).exists()]
    if changed or missing:
        run(["npm", "install", "--no-audit", "--no-fund"], cwd=TOOLS_DIR)


def data_uri(path: Path) -> str:
    ext = path.suffix.lower()
    mime = MIME.get(ext) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"


def build_js(minify: bool, tmp: Path) -> str:
    nm = TOOLS_DIR / "node_modules"
    three_dir = nm / "three"
    entry = (REPO / "src" / "main.js").as_posix()
    if not Path(entry).exists():
        raise SystemExit(f"missing entry {entry}")
    esbuild = nm / ".bin" / "esbuild"
    tmp_out = tmp / "out"
    # esbuild resolves "three" via an import map in the browser; for the bundle we
    # point it at the local npm copy and at its examples/jsm addons directory.
    config = {
        "entryPoints": [entry],
        "bundle": True,
        "format": "iife",
        "platform": "browser",
        "target": ["es2020"],
        "minify": bool(minify),
        "write": False,
        "outdir": tmp_out.as_posix(),
        "absWorkingDir": REPO.as_posix(),
        "nodePaths": [
            nm.as_posix(),
            (REPO / "node_modules").as_posix(),
        ],
        "loader": {
            ".png": "dataurl", ".jpg": "dataurl", ".jpeg": "dataurl",
            ".webp": "dataurl", ".gif": "dataurl", ".svg": "dataurl",
            ".mp3": "file", ".wav": "file", ".ogg": "file", ".m4a": "file",
            ".glb": "file", ".gltf": "file", ".bin": "file",
            ".woff": "file", ".woff2": "file", ".ttf": "file", ".otf": "file",
            ".hdr": "dataurl", ".exr": "dataurl",
        },
        "assetNames": "assets/[name]-[hash]",
        "logLevel": "silent",
        "define": {"process.env.NODE_ENV": '"production"'},
        # Local npm three replaces the import map targets.
        "alias": {
            "three": (three_dir / "build" / "three.module.js").as_posix(),
        },
        "plugins": [],
    }
    # Resolve three/addons/* and any bare specifier that only exists under tools/node_modules.
    # esbuild alias handles exact "three"; addons are handled by nodePaths (tools/node_modules/three/examples/jsm
    # is not a package root), so map them explicitly through a small JS plugin file.
    plugin_src = f"""
import path from 'node:path';
const threeDir = {json.dumps(three_dir.as_posix())};
const repo = {json.dumps(REPO.as_posix())};
const nm = {json.dumps(nm.as_posix())};
const mime = {json.dumps(MIME)};
const fs = await import('node:fs');
const missingGlb = path.join(repo, 'assets', 'models', 'sugar-glider-rigged.glb');
export default [{{
  name: 'sg-glb-fallback',
  setup(build) {{
    // The rigged GLB is optional in this checkout. When the file is absent, hand the
    // dynamic import a tiny empty data: URI so the game falls back to its built-in glider
    // with only a console.warn (no failed network request, no console error).
    build.onResolve({{ filter: /sugar-glider-rigged\\.glb$/ }}, (args) => {{
      if (fs.existsSync(missingGlb)) return null;
      return {{ path: 'missing-glb', namespace: 'sg-missing-glb' }};
    }});
    build.onLoad({{ filter: /.*/, namespace: 'sg-missing-glb' }}, () => ({{
      contents: 'export default "data:model/gltf-binary;base64,";',
      loader: 'js',
    }}));
  }},
}},
{{
  name: 'sg-import-map',
  setup(build) {{
    // three/addons/ -> three/examples/jsm/ (the import map in index.html maps this prefix)
    build.onResolve({{ filter: /^three\\/addons\\// }}, (args) => {{
      const rel = args.path.slice('three/addons/'.length);
      return {{ path: path.join(threeDir, 'examples', 'jsm', rel) }};
    }});
    // three/examples/jsm/ direct path just in case
    build.onResolve({{ filter: /^three\\/examples\\/jsm\\// }}, (args) => {{
      const rel = args.path.slice('three/examples/jsm/'.length);
      return {{ path: path.join(threeDir, 'examples', 'jsm', rel) }};
    }});
    // "three" subpaths (three/src/...) resolve inside the local package.
    build.onResolve({{ filter: /^three\\// }}, (args) => {{
      if (args.path.startsWith('three/addons/') || args.path.startsWith('three/examples/jsm/')) return null;
      return {{ path: path.join(threeDir, args.path.slice('three/'.length)) }};
    }});
    // Remote https imports: esbuild can fetch them natively, but if not allowed we fail clearly.
    // Any other bare package: resolve from tools/node_modules, then repo/node_modules.
    build.onResolve({{ filter: /^[a-zA-Z@][^:/]*$/ }}, (args) => {{
      if (args.path === 'three') return null;
      if (args.importer && args.importer.startsWith(repo)) {{
        // let esbuild try nodePaths first; this fallback only fires if it asks again
      }}
      return null;
    }});
    // Local asset referenced from JS by relative path string that esbuild does not handle
    // is left alone; inlining happens in post-process for emitted files.
  }},
}}];
"""
    plugin_file = tmp / "plugin.mjs"
    plugin_file.write_text(plugin_src)
    config_path = tmp / "esbuild.config.json"
    # esbuild CLI accepts --alias:three=... and --node-paths; plugin via --plugin requires JS API.
    # Use the JS API to combine plugin + alias cleanly.
    driver = f"""
import esbuild from {json.dumps((nm / 'esbuild' / 'lib' / 'main.js').as_uri())};
import plugin from {json.dumps(plugin_file.as_uri())};
const cfg = {{
  entryPoints: [{json.dumps(entry)}],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  minify: {json.dumps(bool(minify))},
  write: false,
  outdir: {json.dumps(tmp_out.as_posix())},
  absWorkingDir: {json.dumps(REPO.as_posix())},
  nodePaths: [{json.dumps(nm.as_posix())}, {json.dumps((REPO / 'node_modules').as_posix())}],
  loader: {json.dumps(config['loader'])},
  assetNames: 'assets/[name]-[hash]',
  logLevel: 'silent',
  define: {{ 'process.env.NODE_ENV': '"production"' }},
  alias: {{ three: {json.dumps((three_dir / 'build' / 'three.module.js').as_posix())} }},
  plugins: plugin,
}};
try {{
  const res = await esbuild.build(cfg);
  const out = {{ errors: [], warnings: res.warnings.map(w => ({{ text: w.text, location: w.location }})), files: [] }};
  for (const f of res.outputFiles) {{
    out.files.push({{ path: f.path, contents: Buffer.from(f.contents).toString('base64') }});
  }}
  process.stdout.write(JSON.stringify(out));
}} catch (e) {{
  process.stdout.write(JSON.stringify({{ errors: (e.errors || [{{ text: String(e) }}]) }}));
  process.exit(1);
}}
"""
    driver_file = tmp / "driver.mjs"
    driver_file.write_text(driver)
    p = subprocess.run(
        ["node", driver_file.as_posix()],
        cwd=REPO, text=True, capture_output=True,
    )
    try:
        result = json.loads(p.stdout or "{}")
    except json.JSONDecodeError:
        sys.stderr.write(p.stdout + "\n" + p.stderr)
        raise SystemExit("esbuild driver produced no JSON")
    errs = result.get("errors") or []
    if errs:
        for e in errs:
            loc = e.get("location") or {}
            where = f"{loc.get('file')}:{loc.get('line')}:{loc.get('column')}" if loc else ""
            sys.stderr.write(f"esbuild error: {e.get('text')} {where}\n")
        raise SystemExit("esbuild bundle failed")
    for w in result.get("warnings") or []:
        sys.stderr.write(f"esbuild warning: {w.get('text')}\n")
    files = {Path(f["path"]): base64.b64decode(f["contents"]) for f in result["files"]}
    js_files = [p_ for p_ in files if p_.suffix == ".js"]
    if len(js_files) != 1:
        raise SystemExit(f"expected one JS output, got {js_files}")
    js = files[js_files[0]].decode("utf-8")
    # Inline emitted asset files (e.g. loaded as "file" for audio/models).
    for p_, data in files.items():
        if p_ in js_files:
            continue
        rel = p_.relative_to(tmp_out).as_posix()
        candidates = ["./" + rel, rel, p_.name]
        uri = None
        for cand in candidates:
            if cand in js:
                if uri is None:
                    mime = MIME.get(p_.suffix.lower(), "application/octet-stream")
                    uri = f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"
                js = js.replace(cand, uri)
    # esbuild's file loader emits "./assets/..."; make sure no "data:" URI keeps a "./" prefix.
    js = js.replace('"' + './data:', '"' + 'data:').replace("'" + './data:', "'" + 'data:')
    return js


def inline_css_urls(css: str, css_dir: Path) -> str:
    def repl(m):
        raw = m.group(1).strip().strip('"\'')
        if raw.startswith(("data:", "http:", "https:", "//", "#")):
            return m.group(0)
        clean = raw.split("?")[0].split("#")[0]
        target = (css_dir / clean).resolve()
        if target.exists() and target.is_file():
            return f"url({data_uri(target)})"
        sys.stderr.write(f"warning: CSS asset not found: {raw} (from {css_dir})\n")
        return m.group(0)
    return re.sub(r"url\(([^)]+)\)", repl, css)


def inline_css_imports(css: str, css_dir: Path, depth: int = 0) -> str:
    if depth > 8:
        return css

    def repl(m):
        raw = m.group(1).strip().strip('"\'')
        if raw.startswith(("data:", "http:", "https:", "//")):
            return m.group(0)
        clean = raw.split("?")[0].split("#")[0]
        target = (css_dir / clean).resolve()
        if target.exists() and target.is_file():
            sub = target.read_text(encoding="utf-8")
            sub = inline_css_imports(sub, target.parent, depth + 1)
            return inline_css_urls(sub, target.parent)
        return m.group(0)
    return re.sub(r"@import\s+(?:url\()?\s*['\"]?([^'\");]+)['\"]?\s*\)?\s*;", repl, css)


def inline_local_attr(tag_html: str, base_dir: Path, attr: str) -> str:
    pat = re.compile(rf'(\b{attr}\s*=\s*)(["\'])([^"\']+)\2', re.I)

    def repl(m):
        raw = m.group(3)
        if raw.startswith(("data:", "http:", "https:", "//", "#", "mailto:", "javascript:")):
            return m.group(0)
        clean = raw.split("?")[0].split("#")[0]
        target = (base_dir / clean).resolve()
        if target.exists() and target.is_file():
            return f'{m.group(1)}"{data_uri(target)}"'
        return m.group(0)
    return pat.sub(repl, tag_html)


def strip_importmap(html: str) -> str:
    # Remove <script type="importmap">...</script>
    return re.sub(r'<script\b[^>]*type\s*=\s*["\']importmap["\'][^>]*>.*?</script>\s*', "", html, flags=re.I | re.S)


def inline_stylesheets(html: str) -> str:
    link_pat = re.compile(r'<link\b[^>]*>', re.I)

    def repl(m):
        tag = m.group(0)
        if not re.search(r'rel\s*=\s*["\']?stylesheet', tag, re.I):
            return tag
        href = re.search(r'href\s*=\s*(["\'])([^"\']+)\1', tag, re.I)
        if not href:
            return tag
        raw = href.group(2)
        if raw.startswith(("http:", "https:", "//", "data:")):
            # Remote stylesheet: keep (still works online).
            return tag
        target = (REPO / raw.split("?")[0]).resolve()
        if not target.exists():
            sys.stderr.write(f"warning: stylesheet not found: {raw}\n")
            return tag
        css = target.read_text(encoding="utf-8")
        css = inline_css_imports(css, target.parent)
        css = inline_css_urls(css, target.parent)
        css = css.replace("</style", "<\\/style")
        return f"<style>\n{css}\n</style>"
    return link_pat.sub(repl, html)


def inline_scripts(html: str, bundle: str) -> tuple[str, bool]:
    used = False
    script_pat = re.compile(r'<script\b([^>]*)\bsrc\s*=\s*(["\'])([^"\']+)\2([^>]*)>\s*</script>', re.I)

    def repl(m):
        nonlocal used
        attrs = m.group(1) + m.group(4)
        raw = m.group(3)
        if raw.startswith(("http:", "https:", "//")):
            return m.group(0)  # external script stays
        target = (REPO / raw.split("?")[0]).resolve()
        if not target.exists():
            sys.stderr.write(f"warning: script not found: {raw}\n")
            return m.group(0)
        if re.search(r'type\s*=\s*["\']module', attrs, re.I) or target.name == "main.js":
            used = True
            safe = bundle.replace("</script", "<\\/script")
            return f"<script>\n{safe}\n</script>"
        # Classic local script: inline its text.
        return f"<script>\n{target.read_text(encoding='utf-8').replace('</script', '<\\/script')}\n</script>"
    html = script_pat.sub(repl, html)
    return html, used


def inline_media_tags(html: str) -> str:
    tag_pat = re.compile(r'<(img|audio|video|source|embed|object)\b[^>]*>', re.I)

    def repl(m):
        tag = m.group(0)
        for attr in ("src", "data", "poster"):
            tag = inline_local_attr(tag, REPO, attr)
        return tag
    return tag_pat.sub(repl, html)


def build(out: Path, minify: bool) -> dict:
    ensure_deps()
    index = REPO / "index.html"
    if not index.exists():
        raise SystemExit("index.html not found")
    html = index.read_text(encoding="utf-8")
    with tempfile.TemporaryDirectory(prefix="sgt_build_") as td:
        js = build_js(minify, Path(td))
    html = strip_importmap(html)
    html = inline_stylesheets(html)
    html, used_bundle = inline_scripts(html, js)
    if not used_bundle:
        # No local module script found (unexpected): append the bundle at the end of body.
        sys.stderr.write("warning: no module script tag found in index.html; appending bundle before </body>\n")
        safe = js.replace("</script", "<\\/script")
        html = html.replace("</body>", f"<script>\n{safe}\n</script>\n</body>")
    html = inline_media_tags(html)
    html = re.sub(r'<link\b[^>]*rel\s*=\s*["\']?modulepreload[^>]*>\s*', "", html, flags=re.I)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    return {"out": str(out), "bytes": out.stat().st_size}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--no-minify", action="store_true")
    args = ap.parse_args()
    info = build(Path(args.out), not args.no_minify)
    print(f"built {info['out']} ({info['bytes']} bytes, {info['bytes'] / 1024:.0f} KiB)")


if __name__ == "__main__":
    main()
