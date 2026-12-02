(() => {
  const browser = document.querySelector('#story-browser');
  const cards = [...browser.querySelectorAll('.story-card')];
  const byId = new Map(cards.map(card => [card.id, card]));
  const picker = document.querySelector('#story-picker');
  const search = document.querySelector('#story-search');
  const contextOnly = document.querySelector('#context-only');
  const treatmentFilter = document.querySelector('#treatment-filter');
  const previous = document.querySelector('#story-prev');
  const next = document.querySelector('#story-next');
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase();
  const wordsIn = value => normalize(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // A drug mentioned as the replacement should not match as the drug that was stopped.
  const drugNames = new Set(wordsIn(`acetazolamide acthar adalimumab albuterol alendronate amiodarone
    apremilast arava azathioprine benzonatate budesonide bupropion cannabidiol cbd carvedilol cellcept
    corlanor corticotropin cortisone cyclophosphamide cyclosporine cymbalta cytoxan dapsone denosumab
    depakote dexamethasone diamox diovan divalproex duloxetine effexor empagliflozin entresto fentanyl
    flovent formoterol fosamax gabapentin gamunex heparin humira hydroxychloroquine imuran inflectra
    infliximab ivabradine ivig jardiance keppra leflunomide levetiracetam lisinopril lyrica methotrexate
    methylprednisolone metoprolol mycophenolate myfortic naltrexone naproxen nintedanib nortriptyline
    ofev otezla oxycodone oxycontin plaquenil prednisolone prednisone pregabalin prolia remicade
    restasis rinvoq rivaroxaban sacubitril sotalol symbicort tessalon tofacitinib upadacitinib
    valsartan venlafaxine ventolin wellbutrin xarelto xeljanz`));
  const index = new Map(cards.map(card => {
    const passages = [...card.querySelectorAll('.pathway .event, .narrator')].map(item => item.textContent);
    const courses = [...card.querySelectorAll('.course')].map(node => {
      const evidence = [...node.querySelectorAll('summary, .course-claim')].map(item => item.textContent);
      const drugs = new Set(wordsIn(node.querySelector('.course-drug').textContent));
      return { step: node.dataset.step, stop: node.dataset.stop, drugs, text: normalize(evidence.join(' ')) };
    });
    return [card, { story: normalize([card.dataset.name, ...passages].join(' ')), courses }];
  }));
  let matches = cards;
  let suggestedSteps = new Map();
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
    if (step?.startsWith('med-')) url.hash = card.id + '-' + step;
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
    const filters = { search: search.value, contextOnly: contextOnly.checked, treatment: treatmentFilter?.value || 'all' };
    if (url.href !== location.href || mode === 'replace') history[mode + 'State'](filters, '', url);
  }

  function filter(requested, step, mode) {
    const words = wordsIn(search.value);
    const requestedDrugs = words.filter(word => drugNames.has(word));
    suggestedSteps = new Map();
    const treatment = treatmentFilter?.value || 'all';
    matches = cards.filter(card => {
      if (contextOnly.checked && card.dataset.context !== 'true') return false;
      const data = index.get(card);
      const context = treatment === 'all' ? data.story : normalize(card.dataset.name);
      const remaining = words.filter(word => drugNames.has(word) || !context.includes(word));
      if (!remaining.length && treatment === 'all') return true;
      const course = data.courses.find(item =>
        (treatment === 'all' || treatment === 'tried' || item.stop === treatment ||
          (treatment === 'paused' && item.stop === 'paused-side-effect')) &&
        requestedDrugs.every(drug => item.drugs.has(drug)) && remaining.every(word => item.text.includes(word)));
      if (course) suggestedSteps.set(card, course.step);
      return Boolean(course);
    });
    picker.replaceChildren(...matches.map(card => new Option(card.dataset.name, card.id)));
    picker.disabled = !matches.length;
    const selected = matches.includes(requested) ? requested : matches[0];
    select(selected, step || suggestedSteps.get(selected), mode);
  }

  function fromLocation() {
    const url = new URL(location.href);
    const requested = byId.get(url.searchParams.get('patient')) || byId.get(url.hash.slice(1)) || byId.get('dan-frank');
    const step = url.searchParams.get('step');
    search.value = history.state?.search || '';
    contextOnly.checked = history.state?.contextOnly === true;
    if (treatmentFilter) treatmentFilter.value = history.state?.treatment || 'all';
    filter(requested, step);
  }

  function selectMatch(card) {
    select(card, suggestedSteps.get(card), 'push');
  }
  picker.addEventListener('change', () => selectMatch(byId.get(picker.value)));
  previous.addEventListener('click', () => selectMatch(matches[matches.indexOf(active) - 1]));
  next.addEventListener('click', () => selectMatch(matches[matches.indexOf(active) + 1]));
  search.addEventListener('input', () => filter(active, null, 'replace'));
  contextOnly.addEventListener('change', () => filter(active, null, 'replace'));
  treatmentFilter?.addEventListener('change', () => filter(active, null, 'replace'));
  document.querySelector('#reset-stories').addEventListener('click', () => {
    search.value = '';
    contextOnly.checked = false;
    if (treatmentFilter) treatmentFilter.value = 'all';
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
    const jump = event.target.closest('.treatment-jump');
    if (jump && active) {
      event.preventDefault();
      const section = active.querySelector('.treatment-path');
      section.tabIndex = -1;
      section.focus({preventScroll: true});
      section.scrollIntoView({block: 'start'});
      return;
    }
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
  if (new URL(location.href).searchParams.get('step')?.startsWith('med-')) {
    active?.querySelector('.course[open] > summary')?.scrollIntoView({block: 'start', behavior: 'instant'});
  }
})();
