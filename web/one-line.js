// A row of choices that stays on one line: wider than its room, it scrolls sideways without a bar, fades at
// the end where there is more, and a choice that is pressed or has the keyboard is brought into view, with a
// little of the one after it, so what goes on is seen to.

const PEEK = 30;                                          // as much of the next one as the fade lets through

// Where the row goes for a choice to be in view: `at` the choice's own place in it, from its start.
export function into({ from, room, all }, at, wide, peek = PEEK) {
  const most = Math.max(0, all - room);
  const keep = (x) => Math.round(Math.max(0, Math.min(most, x)));
  if (at - peek < from) return keep(at - peek);
  if (at + wide + peek > from + room) return keep(Math.min(at - peek, at + wide + peek - room));
  return keep(from);
}

export function oneLine(row) {
  const fade = () => {
    row.toggleAttribute('data-before', row.scrollLeft > 1);
    row.toggleAttribute('data-after', row.scrollWidth - row.clientWidth - row.scrollLeft > 1);
  };
  const show = (node, smooth = true) => {
    if (!node || row.scrollWidth <= row.clientWidth) return;
    const at = node.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    const to = into({ from: row.scrollLeft, room: row.clientWidth, all: row.scrollWidth }, at, node.offsetWidth);
    if (Math.abs(to - row.scrollLeft) > 1) row.scrollTo({ left: to, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };
  const choice = (e) => [...row.children].find((n) => n.contains(e.target));
  row.addEventListener('scroll', fade, { passive: true });
  row.addEventListener('click', (e) => show(choice(e)));
  row.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) show(choice(e)); });
  // A mouse's wheel only goes up and down: over a row that goes on, it goes along it.
  row.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.deltaX || !e.deltaY || row.scrollWidth <= row.clientWidth) return;
    e.preventDefault();
    row.scrollLeft += e.deltaMode ? e.deltaY * 16 : e.deltaY;
  }, { passive: false });
  // Its room changed (the list made narrower, a count came in): what is chosen stays in view.
  new ResizeObserver(() => { show(row.querySelector('[aria-pressed="true"]'), false); fade(); }).observe(row);
  return Object.assign(row, { fade });
}
