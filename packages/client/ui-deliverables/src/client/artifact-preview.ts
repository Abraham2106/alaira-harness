/** Static artifact documents: no scripts, host resources, navigation or application bridge. */
import createDOMPurify from 'dompurify'
import { micromark } from 'micromark'
import type { ArtifactRevision } from '@deepseek-ai/dsh-tool-present/types'

/** Sanitize a complete revision before mounting an opaque, script-free iframe. */
export function artifactPreview(document: ArtifactRevision): string {
  let source = document.content
  if (document.format === 'svg') {
    if (/<!DOCTYPE|<!ENTITY/iu.test(source)) throw new Error('SVG document declarations are unsupported.')
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml')
    if (parsed.querySelector('parsererror') || parsed.documentElement.localName !== 'svg'
      || parsed.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg') throw new Error('Invalid SVG document.')
  } else if (document.format === 'markdown') {
    source = micromark(source)
  }
  const purifier = createDOMPurify(window)
  purifier.addHook('uponSanitizeAttribute', (_node, attribute) => {
    if ((attribute.attrName === 'href' || attribute.attrName === 'xlink:href') && !attribute.attrValue.startsWith('#')) {
      attribute.keepAttr = false
    }
  })
  const clean = purifier.sanitize(source, {
    WHOLE_DOCUMENT: document.format !== 'svg',
    ...(document.format === 'svg' ? { USE_PROFILES: { svg: true } } : {}),
    FORBID_TAGS: ['script', 'noscript', 'base', 'meta', 'link', 'iframe', 'frame', 'object', 'embed', 'foreignObject', 'form', 'input', 'button', 'textarea', 'select', 'set', 'animate', 'animateMotion', 'animateTransform'],
    FORBID_ATTR: ['src', 'srcset', 'action', 'formaction', 'autofocus', 'contenteditable'],
  })
  const html = new DOMParser().parseFromString(document.format === 'svg' ? `<body>${clean}</body>` : clean, 'text/html')
  if (html.querySelectorAll('*').length > 10000) throw new Error('Artifact contains too many elements.')
  const policy = html.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; font-src 'none'; media-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"
  const style = html.createElement('style')
  style.textContent = 'html{color-scheme:light;background:#fff;color:#191919;font:15px/1.55 system-ui,sans-serif}body{margin:20px;overflow-wrap:anywhere}svg{max-width:100%;height:auto}pre{white-space:pre-wrap}code{font-family:monospace}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px}'
  html.head.prepend(policy, style)
  return `<!doctype html>${html.documentElement.outerHTML}`
}
