import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export function ScrollToTop() {
  const { pathname, hash } = useLocation();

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
    const target = id ? document.getElementById(id) : null;
    if (target) target.scrollIntoView({ behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pathname, hash]);

  return null;
}
