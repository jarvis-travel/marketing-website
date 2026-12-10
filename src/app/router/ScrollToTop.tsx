import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const focused = useRef<HTMLElement | null>(null);

  // A link with a #fragment lands on that element (Home's "How we use AI" goes to
  // /data-security#ai, JAR-4464); every other route change starts at the top.
  useEffect(() => {
    // A malformed escape (`/#100%`) throws URIError out of decodeURIComponent, and
    // this effect has no error boundary above it, so letting it throw blanks the
    // whole app on a shared or hand-typed URL. Keep the raw value instead:
    // getElementById then finds nothing and the page starts at the top.
    let id = hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      id = hash.slice(1);
    }
    // Drop the tabindex the previous jump added, so a route change does not
    // leave a stray focus stop behind.
    if (focused.current?.dataset.scrollTarget === 'true') {
      focused.current.removeAttribute('tabindex');
      delete focused.current.dataset.scrollTarget;
    }
    focused.current = null;

    const target = id ? (document.getElementById(id) as HTMLElement | null) : null;
    if (target) {
      // Move focus with the viewport: a keyboard or screen-reader user who
      // followed a #fragment must land ON the target, not just under it.
      if (!target.hasAttribute('tabindex')) {
        target.setAttribute('tabindex', '-1');
        target.dataset.scrollTarget = 'true';
      }
      target.focus({ preventScroll: true });
      focused.current = target;
      target.scrollIntoView({ behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [pathname, hash]);

  return null;
}
