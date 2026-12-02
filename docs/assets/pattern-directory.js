(() => {
  const search = document.querySelector('#pattern-search');
  const status = document.querySelector('#pattern-count');
  const fullCount = status.textContent;
  const normalize = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase();
  const sections = Array.from(document.querySelectorAll('.pattern-topic'), section => ({
    section,
    jump: document.querySelector('.pattern-tools nav a[href="#' + section.id + '"]'),
    entries: Array.from(section.querySelectorAll('.entry'), el => [el, normalize(el.textContent + ' ' + el.dataset.terms)])
  }));
  search.closest('label').hidden = false;
  search.addEventListener('input', () => {
    const words = normalize(search.value).match(/[\p{L}\p{N}]+/gu) || [];
    let total = 0;
    for (const {section, jump, entries} of sections) {
      let visible = 0;
      for (const [el, terms] of entries) {
        el.hidden = !words.every(w => terms.includes(w));
        if (!el.hidden) visible++;
      }
      section.hidden = jump.hidden = visible === 0;
      total += visible;
    }
    status.textContent = !words.length ? fullCount : total ? total + (total === 1 ? ' matching pattern' : ' matching patterns')
      : 'No matching patterns. Try another name or topic.';
  });
})();
