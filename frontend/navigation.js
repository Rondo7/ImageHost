// Shared scroll behavior for the gallery and management navigation.
(() => {
  const header = document.querySelector('.header');
  if (!header) return;

  const threshold = 8;
  const scrollPosition = () => Math.max(0, Math.min(window.scrollY,
    Math.max(0, document.documentElement.scrollHeight - window.innerHeight)));
  let previousY = scrollPosition();
  let distance = 0;
  let direction = 0;
  const show = () => header.classList.remove('header-hidden');

  window.addEventListener('scroll', () => {
    const y = scrollPosition();
    const delta = y - previousY;
    previousY = y;

    const active = document.activeElement;
    const interacting = header.contains(active) &&
      active.matches('input, textarea, [contenteditable="true"], :focus-visible');
    if (y <= header.offsetHeight || interacting) {
      show();
      distance = 0;
      direction = 0;
      return;
    }
    if (!delta) return;
    const nextDirection = Math.sign(delta);
    distance = nextDirection === direction ? distance + Math.abs(delta) : Math.abs(delta);
    direction = nextDirection;
    if (distance >= threshold) {
      header.classList.toggle('header-hidden', direction > 0);
      distance = 0;
    }
  }, { passive: true });

  header.addEventListener('focusin', () => {
    show();
    distance = 0;
    direction = 0;
  });
})();
