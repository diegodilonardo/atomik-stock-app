(() => {
  const bar = document.querySelector('.site-navbar');
  if (!bar) return;
  const toggle = document.getElementById('navigationToggle');
  const groups = [...bar.querySelectorAll('.nav-group')];
  function close() {
    groups.forEach(group => { group.open = false; });
    bar.classList.remove('navigation-open');
    toggle.setAttribute('aria-expanded', 'false');
  }
  toggle.addEventListener('click', () => {
    const open = bar.classList.toggle('navigation-open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  groups.forEach(group => group.querySelector('summary').addEventListener('click', () => {
    groups.filter(other => other !== group).forEach(other => { other.open = false; });
  }));
  bar.addEventListener('click', event => { if (event.target.closest('.nav-item')) close(); }, true);
  document.addEventListener('click', event => { if (!bar.contains(event.target)) close(); });
  bar.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      const opened = groups.find(group => group.open);
      close();
      (opened?.querySelector('summary') || toggle).focus();
    }
  });
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--navbar-height', `${bar.offsetHeight}px`);
  }).observe(bar);
})();
