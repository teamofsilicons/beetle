// Finding on /all-features. The list itself is in the page already, so it reads the same without this.
const find = document.getElementById('find');
const none = document.getElementById('none');
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'");
const sections = [...document.querySelectorAll('.af-section')].map((el) => ({
  el, name: plain(el.querySelector('header').textContent), items: [...el.querySelectorAll('.af-item')].map((item) => ({ item, text: plain(item.textContent) })),
}));

find.addEventListener('input', () => {
  const words = plain(find.value).split(/\s+/).filter(Boolean);
  let any = false;
  for (const { el, name, items } of sections) {
    let some = false;
    for (const { item, text } of items) {
      const fits = words.every((w) => text.includes(w) || name.includes(w));
      item.hidden = !fits;
      some ||= fits;
    }
    el.hidden = !some;
    any ||= some;
  }
  document.querySelector('.af-nav').hidden = words.length > 0;
  none.hidden = any;
});
