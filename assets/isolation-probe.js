// Read-only. Asks the browser what this page could reach on the platform that shows it, and writes
// "reachable" or "blocked". It never shows, stores or sends a value, and it changes nothing outside the page.
(() => {
  const can = (read) => {
    try {
      return Boolean(read());
    } catch {
      return false;
    }
  };
  const ancestors = [];
  for (let w = window; w !== w.parent; w = w.parent) ancestors.push(w.parent);
  const checks = {
    origin: () => self.origin !== 'null',
    parent: () => ancestors.length && window.parent.document.documentElement,
    top: () => ancestors.length && window.top.document.documentElement,
    cookies: () => typeof document.cookie === 'string',
    storage: () => window.localStorage,
    scorm: () => ancestors.some((w) => can(() => w.API || w.API_1484_11)),
  };
  const probe = document.getElementById('isolation-probe');
  let reached = 0;
  for (const [name, read] of Object.entries(checks)) {
    const reachable = can(read);
    if (reachable) reached++;
    probe.querySelector(`[data-check="${name}"]`).textContent = reachable ? 'reachable' : 'blocked';
  }
  const verdict = !ancestors.length ? 'not embedded' : reached ? 'exposed' : 'isolated';
  probe.dataset.verdict = verdict;
  document.getElementById('isolation-verdict').textContent = {
    'not embedded': 'Not embedded: open the package from the platform you want to test.',
    exposed: `Exposed: this content reaches ${reached} of ${Object.keys(checks).length}.`,
    isolated: 'Isolated: this content reaches nothing outside its own page.',
  }[verdict];
})();
