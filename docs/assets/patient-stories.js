(() => {
  const browser = document.querySelector('#story-browser');
  const cards = [...browser.querySelectorAll('.story-card')];
  const byId = new Map(cards.map(card => [card.id, card]));
  const picker = document.querySelector('#story-picker');
  const search = document.querySelector('#story-search');
  const contextOnly = document.querySelector('#context-only');
  const previous = document.querySelector('#story-prev');
  const next = document.querySelector('#story-next');
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase();
  const textIndex = cards.map(card => {
    const passages = [...card.querySelectorAll('.event, .narrator')].map(item => item.textContent);
    return normalize([card.dataset.name, ...passages].join(' '));
  });
  let matches = cards;
  let active = null;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'copy-story';
  const copyStatus = document.createElement('span');
  copyStatus.setAttribute('role', 'status');
  copyStatus.className = 'copy-status';

  function urlFor(card, step) {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('patient', card.id);
    if (step) url.searchParams.set('step', step);
    return url;
  }

  function shareLink(step) {
    const permalink = active.querySelector('.permalink');
    permalink.href = urlFor(active, step);
    permalink.textContent = step ? 'Link to this finding' : 'Link to this story';
    permalink.hidden = false;
    if (navigator.clipboard?.writeText) {
      permalink.after(copy, copyStatus);
      copy.textContent = step ? 'Copy finding link' : 'Copy story link';
      copyStatus.textContent = '';
      permalink.hidden = true;
    }
  }

  function showCard(card, step) {
    for (const item of cards) {
      item.hidden = item !== card;
      item.open = item === card;
    }
    active = card;
    if (card) {
      picker.value = card.id;
      const nodes = [...card.querySelectorAll('.event')];
      const selected = nodes.find(node => node.dataset.step === step);
      for (const node of nodes) node.open = node === selected;
      shareLink(selected?.dataset.step);
    }
    const index = matches.indexOf(card);
    previous.disabled = index <= 0;
    next.disabled = index < 0 || index >= matches.length - 1;
    document.querySelector('#no-stories').hidden = matches.length > 0;
    document.querySelector('#story-count').textContent =
      matches.length ? 'Story ' + (index + 1) + ' of ' + matches.length : '0 stories';
  }

  function select(card, step, mode) {
    showCard(card, step);
    if (!mode) return;
    const url = card ? urlFor(card, step) : new URL(location.pathname, location.href);
    const filters = { search: search.value, contextOnly: contextOnly.checked };
    if (url.href !== location.href || mode === 'replace') history[mode + 'State'](filters, '', url);
  }

  function filter(requested, step, mode) {
    const words = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    matches = cards.filter((card, index) =>
      (!contextOnly.checked || card.dataset.context === 'true') &&
      words.every(word => textIndex[index].includes(word)));
    picker.replaceChildren(...matches.map(card => new Option(card.dataset.name, card.id)));
    picker.disabled = !matches.length;
    const selected = matches.includes(requested) ? requested : matches[0];
    select(selected, step, mode);
  }

  function fromLocation() {
    const url = new URL(location.href);
    const requested = byId.get(url.searchParams.get('patient')) || byId.get(url.hash.slice(1)) || byId.get('dan-frank');
    const step = url.searchParams.get('step');
    search.value = history.state?.search || '';
    contextOnly.checked = history.state?.contextOnly === true;
    filter(requested, step);
  }

  picker.addEventListener('change', () => select(byId.get(picker.value), null, 'push'));
  previous.addEventListener('click', () => select(matches[matches.indexOf(active) - 1], null, 'push'));
  next.addEventListener('click', () => select(matches[matches.indexOf(active) + 1], null, 'push'));
  search.addEventListener('input', () => filter(active, null, 'replace'));
  contextOnly.addEventListener('change', () => filter(active, null, 'replace'));
  document.querySelector('#reset-stories').addEventListener('click', () => {
    search.value = '';
    contextOnly.checked = false;
    filter(byId.get('dan-frank'), null, 'replace');
    search.focus();
  });
  copy.addEventListener('click', async () => {
    const permalink = active.querySelector('.permalink');
    const href = permalink.href;
    try {
      await navigator.clipboard.writeText(href);
      if (active?.querySelector('.permalink')?.href === href) copyStatus.textContent = 'Link copied';
    } catch {
      if (active?.querySelector('.permalink')?.href === href) {
        permalink.hidden = false;
        copyStatus.textContent = 'Use the link to copy its address.';
      }
    }
  });

  browser.addEventListener('click', event => {
    const summary = event.target.closest('.event > summary');
    if (!summary || !active) return;
    // Keep native summary keyboard activation while showing one finding at a time.
    event.preventDefault();
    const node = summary.parentElement;
    const step = node.open ? null : node.dataset.step;
    select(active, step, 'push');
  });
  window.addEventListener('popstate', fromLocation);
  fromLocation();
  browser.classList.add('enhanced');
  document.querySelector('#story-controls').hidden = false;
  document.querySelector('#results-bar').hidden = false;
})();
