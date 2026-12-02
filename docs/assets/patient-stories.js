(() => {
  const browser = document.querySelector('#story-browser');
  const cards = [...browser.querySelectorAll('.story-card')];
  const byId = new Map(cards.map(card => [card.id, card]));
  const picker = document.querySelector('#story-picker');
  const search = document.querySelector('#story-search');
  const contextOnly = document.querySelector('#context-only');
  const connectionsOnly = document.querySelector('#connections-only');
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
    const passages = [...card.querySelectorAll('.pathway summary, .pathway .evidence > p, .pathway .recordings, .narrator')].map(item => item.textContent);
    const courses = [...card.querySelectorAll('.course')].map(node => {
      const evidence = [...node.querySelectorAll('summary, .course-claim')].map(item => item.textContent);
      const drugs = new Set(wordsIn(node.querySelector('.course-drug').textContent));
      return { step: node.dataset.step, stop: node.dataset.stop, drugs, text: normalize(evidence.join(' ')) };
    });
    return [card, { story: normalize([card.dataset.name, ...passages].join(' ')), courses, connected: !!card.querySelector('.story-connections, .pattern-card') }];
  }));
  let matches = cards;
  let suggestedSteps = new Map();
  let active = null;
  let activePattern = null;
  let closingPattern = null;
  const patternPages = new Map();
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'copy-story';
  const copyStatus = document.createElement('span');
  copyStatus.setAttribute('role', 'status');
  copyStatus.className = 'copy-status';
  const returnLink = document.createElement('button');
  returnLink.className = 'comparison-return';
  returnLink.type = 'button';
  returnLink.addEventListener('click', () => history.back());

  function urlFor(card, step) {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('patient', card.id);
    if (step) url.searchParams.set('step', step);
    if (step && document.getElementById(card.id + '-' + step)) url.hash = card.id + '-' + step;
    return url;
  }

  function shareLink(step, section) {
    const permalink = active.querySelector('.permalink');
    const url = urlFor(active, step);
    if (section) url.hash = section.id;
    const plural = section?.classList.contains('story-connections');
    let label = step ? 'finding' : 'story';
    if (plural) label = 'connections';
    else if (section) label = section.matches('.pattern-card') ? 'shared pattern' : 'comparison';
    permalink.href = url;
    permalink.textContent = 'Link to ' + (plural ? 'these ' : 'this ') + label;
    permalink.hidden = false;
    if (navigator.clipboard?.writeText) {
      permalink.after(copy, copyStatus);
      copy.textContent = 'Copy ' + label + ' link';
      copyStatus.textContent = '';
      permalink.hidden = true;
    }
  }

  function setMenu(card, open) {
    const toggle = card?.querySelector('.pattern-menu-toggle');
    if (!toggle) return;
    document.getElementById(toggle.getAttribute('aria-controls')).hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  async function loadPattern(panel) {
    if (panel.querySelector('.pattern-content') || panel.getAttribute('aria-busy') === 'true') return;
    const fallback = panel.querySelector('.pattern-page');
    const url = new URL(fallback.href);
    url.hash = '';
    let meta = panel.querySelector('.panel-meta');
    if (!meta) {
      meta = document.createElement('div');
      meta.className = 'panel-meta';
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = 'Shared pattern';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'panel-close pattern-close';
      close.textContent = 'Close';
      meta.append(label, close);
      panel.prepend(meta);
    }
    const notice = panel.querySelector('[role="status"]') || document.createElement('p');
    notice.setAttribute('role', 'status');
    notice.textContent = 'Loading patient stories…';
    meta.after(notice);
    panel.setAttribute('aria-busy', 'true');
    // Fetch only an opened group. All patients in that group share a single request.
    if (!patternPages.has(url.href)) {
      const request = fetch(url).then(async response => {
        if (!response.ok) throw new Error('Pattern page unavailable');
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const content = doc.querySelector('.pattern-content');
        if (!content?.querySelector('.pattern-members')) throw new Error('Missing comparison');
        return content;
      }).catch(err => { patternPages.delete(url.href); throw err; });
      patternPages.set(url.href, request);
    }
    try {
      const content = (await patternPages.get(url.href)).cloneNode(true);
      const owner = panel.closest('.story-card');
      const rows = content.querySelectorAll('.pattern-member');
      for (const row of rows) {
        row.removeAttribute('id'); // Canonical member anchors belong to the group page.
        const peer = byId.get(row.dataset.patient);
        const link = row.querySelector('.pattern-peer');
        if (peer === owner) {
          const current = document.createElement('span');
          current.className = 'panel-current';
          current.textContent = 'Current chart';
          row.querySelector('strong').after(current);
          link.remove();
          row.parentElement.prepend(row);
        } else {
          const step = new URL(link.getAttribute('href'), url).searchParams.get('step');
          link.href = urlFor(peer, step);
        }
      }
      const count = document.createElement('span');
      count.className = 'panel-total';
      count.textContent = rows.length + ' stories';
      meta.firstElementChild.after(count);
      const title = document.createElement('h4');
      title.textContent = content.dataset.title;
      notice.replaceWith(title, content);
      fallback.textContent = 'Open the full pattern page';
    } catch {
      notice.textContent = 'Use the full pattern page to read these accounts.';
    } finally {
      panel.removeAttribute('aria-busy');
    }
  }

  function showPattern(pattern, open) {
    pattern.hidden = !open;
    pattern.closest('.pattern-collection').hidden = !open;
    const owner = pattern.closest('.story-card');
    for (const link of owner.querySelectorAll('.pattern-jump')) {
      if (link.getAttribute('aria-controls') === pattern.id) link.setAttribute('aria-expanded', String(open));
    }
    activePattern = open ? pattern : null;
    if (open) loadPattern(pattern);
  }

  function showCard(card, step) {
    returnLink.remove();
    if (activePattern) showPattern(activePattern, false);
    setMenu(active, false);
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
    const position = matches.indexOf(card);
    previous.disabled = position <= 0;
    next.disabled = position < 0 || position >= matches.length - 1;
    document.querySelector('#no-stories').hidden = matches.length > 0;
    document.querySelector('#story-count').textContent =
      matches.length ? 'Story ' + (position + 1) + ' of ' + matches.length : '0 stories';
  }

  function currentFilters() {
    return { search: search.value, contextOnly: contextOnly.checked, treatment: treatmentFilter?.value || 'all', connected: connectionsOnly?.checked || false };
  }

  function restoreFilters(state) {
    search.value = state?.search || '';
    contextOnly.checked = state?.contextOnly === true;
    if (connectionsOnly) connectionsOnly.checked = state?.connected === true;
    if (treatmentFilter) treatmentFilter.value = state?.treatment || 'all';
  }

  function select(card, step, mode) {
    showCard(card, step);
    if (!mode) return;
    const url = card ? urlFor(card, step) : new URL(location.pathname, location.href);
    if (url.href !== location.href || mode === 'replace') history[mode + 'State'](currentFilters(), '', url);
  }

  function filter(requested, step, mode) {
    const words = wordsIn(search.value);
    const requestedDrugs = words.filter(word => drugNames.has(word));
    suggestedSteps = new Map();
    const treatment = treatmentFilter?.value || 'all';
    matches = cards.filter(card => {
      if (contextOnly.checked && card.dataset.context !== 'true') return false;
      const data = index.get(card);
      if (connectionsOnly?.checked && !data.connected) return false;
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
    const anchor = document.getElementById(url.hash.slice(1));
    const requested = byId.get(url.searchParams.get('patient')) || anchor?.closest('.story-card') || byId.get('dan-frank');
    const step = anchor?.matches('.pattern-card') && requested.contains(anchor) ? anchor.dataset.step : url.searchParams.get('step');
    restoreFilters(history.state);
    filter(requested, step);
    revealTarget(url);
    if (closingPattern) {
      const { id, menu } = closingPattern;
      closingPattern = null;
      if (active?.contains(document.getElementById(id))) {
        if (menu) setMenu(active, true);
        const links = active.querySelectorAll(menu ? '.pattern-menu .pattern-jump' : '.event[open] .pattern-jump');
        const opener = [...links].find(link => link.getAttribute('aria-controls') === id);
        opener?.focus();
      }
    }
  }

  function revealTarget(url) {
    if (!active) return;
    const event = active.querySelector('.event[open]');
    const anchor = document.getElementById(url.hash.slice(1));
    let target;
    if (anchor && active.contains(anchor) && anchor.matches('.story-connections, .connection-card, .pattern-card')) {
      if (anchor.matches('.pattern-card')) showPattern(anchor, true);
      shareLink(event?.dataset.step, anchor);
      target = anchor;
    } else if (event && (url.searchParams.has('step') && (!url.hash || event.contains(anchor)))) {
      target = event.querySelector('summary');
      if (history.state?.returnFrom) {
        const label = history.state.returnToPattern ? 'shared pattern' : 'comparison';
        returnLink.textContent = 'Return to ' + history.state.returnFrom + '’s ' + label;
        target.after(returnLink);
      }
    }
    if (target) {
      target.focus({preventScroll: true});
      target.scrollIntoView({block: 'start', behavior: 'instant'});
    }
  }

  function followConnection(link) {
    const url = new URL(link.href);
    const openStep = active.querySelector('.event[open]')?.dataset.step;
    if (link.matches('.pattern-jump')) {
      const pattern = document.getElementById(link.getAttribute('aria-controls'));
      if (!pattern || !active.contains(pattern)) return;
      const inChart = urlFor(active, pattern.dataset.step);
      inChart.hash = pattern.id;
      if (inChart.href !== location.href) {
        history.pushState({ ...currentFilters(), patternEntry: link.closest('.pattern-menu') ? 'menu' : 'finding' }, '', inChart);
      }
      showCard(active, pattern.dataset.step);
      revealTarget(inChart);
      return;
    }
    if (link.classList.contains('connection-jump')) {
      if (openStep) url.searchParams.set('step', openStep);
      if (url.href !== location.href) history.pushState(currentFilters(), '', url);
      if (activePattern) showPattern(activePattern, false);
      setMenu(active, false);
      returnLink.remove();
      revealTarget(url);
      return;
    }
    const origin = urlFor(active, openStep);
    const source = link.closest('.pattern-card, .connection-card');
    origin.hash = source.id;
    const returnFrom = active.dataset.name;
    // A comparison can also be reached by scrolling. Save that exact return point.
    const patternEntry = source.matches('.pattern-card') ? history.state?.patternEntry : null;
    history.replaceState({ ...currentFilters(), patternEntry }, '', origin);
    const peer = byId.get(url.searchParams.get('patient'));
    const step = url.searchParams.get('step');
    if (!matches.includes(peer)) restoreFilters(null);
    filter(peer, step);
    history.pushState({ ...currentFilters(), returnFrom, returnToPattern: source.matches('.pattern-card') }, '', url);
    revealTarget(url);
  }

  function selectMatch(card) {
    select(card, suggestedSteps.get(card), 'push');
  }
  picker.addEventListener('change', () => selectMatch(byId.get(picker.value)));
  previous.addEventListener('click', () => selectMatch(matches[matches.indexOf(active) - 1]));
  next.addEventListener('click', () => selectMatch(matches[matches.indexOf(active) + 1]));
  search.addEventListener('input', () => filter(active, null, 'replace'));
  contextOnly.addEventListener('change', () => filter(active, null, 'replace'));
  connectionsOnly?.addEventListener('change', () => filter(active, null, 'replace'));
  treatmentFilter?.addEventListener('change', () => filter(active, null, 'replace'));
  document.querySelector('#reset-stories').addEventListener('click', () => {
    restoreFilters(null);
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
    const menuToggle = event.target.closest('.pattern-menu-toggle');
    if (menuToggle && active) {
      setMenu(active, menuToggle.getAttribute('aria-expanded') !== 'true');
      return;
    }
    if (event.target.closest('.pattern-close') && activePattern) {
      if (history.state?.patternEntry) {
        closingPattern = { id: activePattern.id, menu: history.state.patternEntry === 'menu' };
        history.back();
      } else {
        const pattern = activePattern;
        select(active, pattern.dataset.step, 'replace');
        [...active.querySelectorAll('.event[open] .pattern-jump')].find(link => link.getAttribute('aria-controls') === pattern.id)?.focus();
      }
      return;
    }
    const connection = event.target.closest('a.connection-jump, a.connection-finding, a.pattern-jump, a.pattern-peer');
    if (connection && active && !event.defaultPrevented && event.button === 0 &&
        !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      followConnection(connection);
      return;
    }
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
  browser.querySelectorAll('.pattern-card, .pattern-collection, .pattern-menu').forEach(node => node.hidden = true);
  browser.querySelectorAll('.pattern-menu-toggle, .pattern-close').forEach(button => button.hidden = false);
  browser.querySelectorAll('.pattern-jump').forEach(link => link.setAttribute('aria-expanded', 'false'));
  browser.classList.add('enhanced');
  document.querySelector('#story-controls').hidden = false;
  document.querySelector('#results-bar').hidden = false;
  fromLocation();
  // Font swaps can shift a deep-linked comparison below a long medication history.
  const initialTarget = document.activeElement;
  if (initialTarget?.matches('.connection-card, .story-connections, .pattern-card') && document.fonts) {
    document.fonts.ready.then(() => requestAnimationFrame(() => {
      if (document.activeElement === initialTarget && initialTarget.getBoundingClientRect().top < 0) {
        initialTarget.scrollIntoView({block: 'start', behavior: 'instant'});
      }
    }));
  }
})();
