// These functions run in the page through Playwright's page.evaluate().
export function inspectPage({ dark }) {
  const findings = [];
  const images = [];
  const links = [];
  const headers = [];
  const textBoxes = [];
  const wideElements = [];
  const root = document.documentElement;
  const viewport = root.clientWidth;
  const styles = new WeakMap();
  const styleOf = element => {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  };
  const identify = element => element.id
    ? '#' + CSS.escape(element.id)
    : element.localName + [...element.classList].slice(0, 2).map(name => '.' + CSS.escape(name)).join('');
  const report = (check, severity, message, details = {}) => {
    findings.push({ check, severity, message, ...details });
  };
  const directText = element => [...element.childNodes].filter(node =>
    node.nodeType === Node.TEXT_NODE && node.textContent.trim());
  const intersects = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  const textRanges = nodes => nodes.flatMap(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()];
  });
  const clippedHorizontally = (element, rect) => {
    for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (parent === document.body) continue;
      const overflow = styleOf(parent).overflowX;
      if (['auto', 'scroll', 'hidden', 'clip'].includes(overflow)) {
        const bounds = parent.getBoundingClientRect();
        if (bounds.width && (rect.left < bounds.left - 2 || rect.right > bounds.right + 2)) return true;
      }
    }
    return false;
  };
  const placeholder = /\blorem\s+ipsum\b|\byour\s+company\b|\bTODO\b|\[object Object\]|\bundefined\b|\bNaN\b/i;
  const yPosition = rect => Math.max(0, Math.round(rect.top + scrollY - 100));
  const headingSelector = 'h1,h2,h3,h4,h5,h6,[role="heading"]';

  // Resolve the browser's canvas color and normalize computed CSS colors to sRGB.
  const probe = document.createElement('span');
  probe.style.cssText = 'color: Canvas !important; display: none !important';
  document.body.append(probe);
  const canvasColor = getComputedStyle(probe).color;
  probe.remove();
  const pixel = document.createElement('canvas');
  pixel.width = pixel.height = 1;
  const painter = pixel.getContext('2d', { willReadFrequently: true });
  const colors = new Map();
  function rgba(color) {
    if (!colors.has(color)) {
      painter.clearRect(0, 0, 1, 1);
      painter.fillStyle = color;
      painter.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = painter.getImageData(0, 0, 1, 1).data;
      colors.set(color, [r, g, b, a / 255]);
    }
    return colors.get(color);
  }
  const blend = (front, back) => back.map((channel, i) => front[i] * front[3] + channel * (1 - front[3]));
  function backgroundBehind(element) {
    const layers = [];
    let opaque = false;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const style = styleOf(ancestor);
      if (Number(style.opacity) < 1 || style.mixBlendMode !== 'normal' || style.filter !== 'none') return;
      if (!opaque) {
        if (style.backgroundImage !== 'none' || style.backdropFilter !== 'none') return;
        const color = rgba(style.backgroundColor);
        layers.push(color);
        opaque = color[3] === 1;
      }
    }
    return layers.reverse().reduce((back, front) => blend(front, back), rgba(canvasColor).slice(0, 3));
  }
  const luminance = rgb => rgb.reduce((sum, channel, index) => {
    const srgb = channel / 255;
    const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  let contrastSamples = 0;
  const wideAncestors = new Set();
  const headings = new Set();

  for (const element of document.body.querySelectorAll('*')) {
    const style = styleOf(element);
    const rect = element.getBoundingClientRect();
    const rendered = rect.width > 0 && rect.height > 0 && style.visibility === 'visible';
    const excluded = element.closest('[inert], [aria-hidden="true"], [hidden]');
    const selector = identify(element);

    if (element.matches('a[href], area[href], a[role="link"]')) {
      const href = element.getAttribute('href')?.trim() ?? '';
      if (!href || href === '#') {
        report('placeholder-link', 'warning', href ? 'Link points to "#".' : 'Link has an empty href.', {
          element: selector, href, y: yPosition(rect)
        });
      } else if (!href.startsWith('#')) {
        links.push({ href, base: element.baseURI, element: selector, y: yPosition(rect) });
      }
    }

    if (element instanceof HTMLImageElement) {
      if (!element.hasAttribute('alt')) {
        report('missing-alt', 'error', 'Image has no alt attribute.', {
          element: selector, src: element.currentSrc || element.getAttribute('src'), y: yPosition(rect)
        });
      }
      if (rendered) {
        images.push({
          element: selector,
          src: element.currentSrc || element.src,
          complete: element.complete,
          naturalWidth: element.naturalWidth,
          naturalHeight: element.naturalHeight,
          width: element.clientWidth || rect.width,
          height: element.clientHeight || rect.height,
          y: yPosition(rect)
        });
      }
    }

    if (excluded || style.visibility !== 'visible') continue;
    if (element.matches(headingSelector) && element.getClientRects().length) {
      if (element.matches('h1')) headings.add(element);
      const label = element.getAttribute('aria-label') ||
        element.getAttribute('aria-labelledby')?.trim().split(/\s+/)
          .map(id => document.getElementById(id)?.textContent).join(' ');
      if (!element.innerText?.trim() && !label?.trim() &&
          ![...element.querySelectorAll('img[alt]')].some(img => img.alt.trim())) {
        report('empty-heading', 'warning', 'Heading has no text or accessible label.', { element: selector, y: yPosition(rect) });
      }
    }
    if (rendered && rect.width > viewport + 2 && !clippedHorizontally(element, rect)) {
      let covered = false;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (wideAncestors.has(parent)) {
          covered = true;
          break;
        }
      }
      if (!covered) {
        wideAncestors.add(element);
        wideElements.push({ element: selector, width: Math.round(rect.width), y: yPosition(rect) });
      }
    }
    if (rendered && ['fixed', 'sticky'].includes(style.position) && rect.bottom > 0 && rect.top < innerHeight &&
        (element.matches('header, [role="banner"]') || element.querySelector('header, [role="banner"]') ||
          (rect.top < 160 && rect.width >= viewport / 2))) {
      headers.push({ element, rect });
    }

    if (element.matches('script,style,noscript,template,textarea,option')) continue;
    const nodes = directText(element);
    const boxes = nodes.length ? textRanges(nodes) : [];
    if (!boxes.length || !boxes.some(box => box.width > 0 && box.height > 0)) continue;
    const value = nodes.map(node => node.textContent).join(' ').trim();
    const match = value.match(placeholder);
    if (match) {
      const start = Math.max(0, match.index - 30);
      report('placeholder-text', 'error', 'Possible placeholder text: ' + value.slice(start, start + 100), {
        element: selector, y: yPosition(boxes[0])
      });
    }
    const onscreenBoxes = boxes.filter(box => box.bottom > 0 && box.top < innerHeight);
    if (onscreenBoxes.length) textBoxes.push({ element, boxes: onscreenBoxes });

    if (!dark || contrastSamples >= 150) continue;
    const background = backgroundBehind(element);
    if (!background) continue;
    contrastSamples++;
    const foreground = blend(rgba(style.color), background);
    const light = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    const ratio = (light[0] + 0.05) / (light[1] + 0.05);
    const large = parseFloat(style.fontSize) >= 24 ||
      (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
    const minimum = large ? 3 : 4.5;
    if (ratio < minimum) {
      report('dark-contrast', 'error', 'Text contrast is below ' + minimum + ':1.', {
        element: selector, text: value.slice(0, 100), ratio: Number(ratio.toFixed(2)), minimum, y: yPosition(boxes[0])
      });
    }
  }

  const scrollWidth = Math.max(root.scrollWidth, document.body.scrollWidth);
  if (scrollWidth > viewport + 2) {
    report('horizontal-overflow', 'error', 'Document is wider than the viewport.', { scrollWidth, viewportWidth: viewport });
  }
  for (const details of wideElements) {
    report('oversized-element', 'error', 'Element is wider than the viewport.', details);
  }
  for (const [index, header] of headers.entries()) {
    const other = headers.slice(index + 1).find(candidate => !candidate.element.contains(header.element) &&
      !header.element.contains(candidate.element) && intersects(header.rect, candidate.rect));
    if (other) {
      report('fixed-header-overlap', 'error', 'Fixed or sticky headers overlap.', {
        element: identify(header.element), overlaps: identify(other.element)
      });
    }
    if (textBoxes.some(({ element, boxes }) => !header.element.contains(element) && !element.contains(header.element) &&
        boxes.some(box => {
          if (!intersects(header.rect, box)) return false;
          const x = (Math.max(header.rect.left, box.left, 0) + Math.min(header.rect.right, box.right, viewport)) / 2;
          const y = (Math.max(header.rect.top, box.top, 0) + Math.min(header.rect.bottom, box.bottom, innerHeight)) / 2;
          const stack = document.elementsFromPoint(x, y);
          const overlay = stack.findIndex(layer => header.element.contains(layer));
          const text = stack.indexOf(element);
          return overlay >= 0 && text > overlay;
        }))) {
      report('fixed-header-overlap', 'error', 'A fixed or sticky header covers page text at the top of the page.', {
        element: identify(header.element)
      });
    }
  }

  for (const [name, value] of [
    ['title', document.title],
    ['meta description', document.querySelector('meta[name="description" i]')?.content],
    ['canonical', document.querySelector('link[rel~="canonical" i]')?.getAttribute('href')],
    ['og:image', document.querySelector('meta[property="og:image" i]')?.content],
    ['lang', root.lang]
  ]) {
    if (!value?.trim()) report('seo-missing', 'warning', 'Missing or empty ' + name + '.', { field: name });
  }
  if (headings.size !== 1) report('seo-h1', 'warning', 'Expected one visible h1, found ' + headings.size + '.', { count: headings.size });

  return { findings, images, links };
}

export async function checkScrollReveal() {
  const pending = new Map();
  const revealed = new WeakSet();
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const scroll = top => window.scrollTo({ top, left: 0, behavior: 'instant' });
  const maxScroll = () => Math.max(0, document.documentElement.scrollHeight - innerHeight);

  function sample() {
    for (const element of [...pending.keys()]) {
      if (element.isConnected && Number(getComputedStyle(element).opacity) > 0) {
        revealed.add(element);
        pending.delete(element);
      }
    }
    const styles = new Map();
    const getStyle = element => {
      if (!styles.has(element)) styles.set(element, getComputedStyle(element));
      return styles.get(element);
    };
    const candidates = document.querySelectorAll('body *');
    for (const element of candidates) {
      if (!(element instanceof HTMLElement || element instanceof SVGSVGElement) ||
          element.closest('[aria-hidden="true"],[inert],[hidden],dialog:not([open])')) continue;
      if (!element.matches('img,svg,video,canvas,input,select,textarea') &&
          ![...element.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || rect.bottom <= 0 || rect.top >= innerHeight ||
          rect.right <= 0 || rect.left >= innerWidth || getStyle(element).visibility !== 'visible') continue;
      let blocker;
      let overlay = false;
      for (let ancestor = element; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
        const style = getStyle(ancestor);
        if (style.position === 'fixed') {
          overlay = true;
          break;
        }
        if (Number(style.opacity) === 0) blocker = ancestor;
      }
      if (!overlay && blocker && !revealed.has(blocker) && !pending.has(blocker)) {
        pending.set(blocker, Math.round(scrollY));
      }
    }
  }

  scroll(0);
  let y = 0;
  const step = Math.round(innerHeight * 0.75);
  // Bound infinite-scroll pages while still trying the bottom of the loaded document.
  for (let count = 0; count < 120; count++) {
    scroll(y);
    sample();
    await wait(95);
    sample();
    const bottom = maxScroll();
    if (y >= bottom) break;
    y = Math.min(y + step, bottom);
  }
  const truncated = y < maxScroll() || scrollY + 2 < y;
  if (truncated) scroll(maxScroll());
  await wait(750);
  sample();
  const findings = [];
  for (const [element, position] of pending) {
    if (!element.isConnected || Number(getComputedStyle(element).opacity) > 0) continue;
    findings.push({
      check: 'stuck-reveal',
      severity: 'error',
      message: 'Content stayed at opacity 0 during the scroll pass.',
      element: element.id ? '#' + CSS.escape(element.id) : element.localName,
      y: position
    });
  }
  if (truncated) {
    findings.push({
      check: 'scroll-limit', severity: 'warning',
      message: 'The scroll pass could not sample the entire document.'
    });
  }
  scroll(0);
  return findings;
}
