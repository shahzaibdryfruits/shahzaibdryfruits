/**
 * Rasterise a live DOM node by handing it back to the browser as an SVG
 * <foreignObject>, then painting that onto a canvas.
 *
 * The obvious alternative — html2canvas — re-implements layout and text
 * painting in JavaScript, and on this receipt it gets three things wrong that
 * the customer actually sees:
 *
 *   1. any letter-spacing (the shop name carries `tracking-tight`) makes it
 *      draw text grapheme-by-grapheme, which destroys the cursive joins in
 *      Urdu — "زاہد کریانہ سٹور" came out as disconnected letters;
 *   2. the 1.7 line-height Urdu uses puts every text run below its own box, so
 *      the row rules print as strikethrough across the item names;
 *   3. borders on <tr> under `border-collapse: collapse` land mid-row.
 *
 * Letting the browser render its own layout removes that entire class of bug
 * by construction: what gets shared is what was previewed. The cost is that an
 * <img>-rendered SVG cannot fetch anything, so styles and fonts have to travel
 * inside the markup — hence the style inlining and font embedding below.
 */

// Everything that changes how the receipt looks. A full getComputedStyle copy
// would be ~340 declarations a node, which on a 60-line bill is megabytes of
// markup; this is the subset that actually paints.
const PAINTED_PROPERTIES = [
  "box-sizing", "display", "position", "overflow-wrap", "word-break", "white-space",
  "font-family", "font-size", "font-weight", "font-style", "font-variant-numeric",
  "line-height", "letter-spacing", "color", "text-align", "text-decoration", "text-indent",
  "direction", "unicode-bidi", "vertical-align", "background-color",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "border-radius", "border-collapse", "border-spacing", "table-layout",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left",
  "width", "min-width", "max-width", "height",
  "flex-direction", "justify-content", "align-items", "flex-grow", "flex-shrink", "flex-basis"
];

function copyPaintedStyles(source, target) {
  const computed = window.getComputedStyle(source);
  let css = "";
  for (const property of PAINTED_PROPERTIES) {
    const value = computed.getPropertyValue(property);
    if (value) css += `${property}:${value};`;
  }
  target.setAttribute("style", css);
}

// Walk both trees in lockstep. cloneNode(true) guarantees the same shape, so
// the two walks stay aligned without needing to match nodes by identity.
function inlineStyleTree(source, target) {
  copyPaintedStyles(source, target);
  const sourceChildren = source.children;
  const targetChildren = target.children;
  for (let i = 0; i < sourceChildren.length; i += 1) {
    inlineStyleTree(sourceChildren[i], targetChildren[i]);
  }
}

function toBase64(buffer) {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

// Only the ranges this receipt can actually contain: Arabic (Urdu) and Latin
// (prices, dates, "PKR"). Pulling every subset Google offers would add a few
// hundred KB of base64 to a bill that uses none of it.
function isNeededSubset(unicodeRange) {
  if (!unicodeRange) return true;
  return /U\+0(6|0)/i.test(unicodeRange);
}

let fontCssPromise = null;

/**
 * Inline the webfonts the page already loaded. `force-cache` keeps this working
 * on a counter with no signal — the files are in the HTTP cache from page load.
 * If anything here fails the receipt still renders, just in the platform's own
 * Arabic face, so this never blocks a share.
 */
function embeddedFontCss() {
  if (fontCssPromise) return fontCssPromise;
  fontCssPromise = (async () => {
    const link = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).find((node) =>
      node.href.includes("fonts.googleapis.com")
    );
    if (!link) return "";
    const source = await fetch(link.href, { cache: "force-cache" }).then((r) => (r.ok ? r.text() : ""));
    if (!source) return "";

    const blocks = source.split("@font-face").slice(1);
    const embedded = await Promise.all(
      blocks.map(async (block) => {
        const range = /unicode-range:\s*([^;]+);/.exec(block);
        if (!isNeededSubset(range && range[1])) return "";
        const url = /url\((https:\/\/[^)]+\.woff2)\)/.exec(block);
        if (!url) return "";
        try {
          const buffer = await fetch(url[1], { cache: "force-cache" }).then((r) =>
            r.ok ? r.arrayBuffer() : null
          );
          if (!buffer) return "";
          const dataUri = `data:font/woff2;base64,${toBase64(buffer)}`;
          return `@font-face${block.replace(url[1], dataUri)}`;
        } catch {
          return "";
        }
      })
    );
    return embedded.join("");
  })().catch(() => "");
  // Only keep a result worth reusing. A share attempted with no signal would
  // otherwise pin the session to system fonts even once the shop is back online.
  fontCssPromise = fontCssPromise.then((css) => {
    if (!css) fontCssPromise = null;
    return css;
  });
  return fontCssPromise;
}

function svgDataUri(markup) {
  // encodeURIComponent rather than btoa: the receipt is full of Urdu, and btoa
  // throws on anything outside Latin-1.
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not rasterise the receipt."));
    image.src = src;
  });
}

/**
 * Paint `element` onto a canvas at `scale`× device pixels.
 * Throws if the browser refuses to render the SVG, so callers can fall back.
 */
export async function nodeToCanvas(element, { scale = 2, background = "#ffffff" } = {}) {
  // offsetWidth/Height, not getBoundingClientRect: the inlined styles describe
  // the element's own layout box, so a CSS transform or zoom on an ancestor
  // would otherwise size the canvas for a box the markup doesn't describe.
  const width = Math.ceil(element.offsetWidth);
  const height = Math.ceil(element.offsetHeight);

  const clone = element.cloneNode(true);
  inlineStyleTree(element, clone);
  // The clone is positioned by the wrapper below, not by whatever the original
  // sat inside.
  clone.style.margin = "0";
  clone.style.width = `${width}px`;

  const fontCss = await embeddedFontCss();
  const serialised = new XMLSerializer().serializeToString(clone);

  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;background:${background}">` +
    (fontCss ? `<style>${fontCss}</style>` : "") +
    serialised +
    `</div></foreignObject></svg>`;

  const image = await loadImage(svgDataUri(markup));

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext("2d");
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.drawImage(image, 0, 0, width, height);

  // A foreignObject that failed to render leaves the canvas blank. Safari has
  // historically done exactly that, so verify rather than ship an empty bill.
  if (isBlank(canvas, background)) throw new Error("Receipt rendered blank.");
  return canvas;
}

function isBlank(canvas, background) {
  const context = canvas.getContext("2d");
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, Math.min(height, 2000));
  const probe = document.createElement("canvas").getContext("2d");
  probe.fillStyle = background;
  probe.fillRect(0, 0, 1, 1);
  const [br, bg, bb] = probe.getImageData(0, 0, 1, 1).data;
  for (let i = 0; i < data.length; i += 4 * 97) {
    if (data[i] !== br || data[i + 1] !== bg || data[i + 2] !== bb) return false;
  }
  return true;
}
