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
  const index = new Map();
  function indexedStory(card) {
    if (index.has(card)) return index.get(card);
    const passages = [...card.querySelectorAll('.pathway summary, .pathway .evidence > p, .pathway .evidence > .recordings, .narrator')].map(item => item.textContent);
    const courses = [...card.querySelectorAll('.course')].map(node => {
      const evidence = [...node.querySelectorAll('summary, .course-claim')].map(item => item.textContent);
      const drugs = new Set(wordsIn(node.querySelector('.course-drug').textContent));
      return { step: node.dataset.step, stop: node.dataset.stop, drugs, text: normalize(evidence.join(' ')) };
    });
    const data = { story: normalize([card.dataset.name, ...passages].join(' ')), courses };
    index.set(card, data);
    return data;
  }
  let matches = cards;
  let suggestedSteps = new Map();
  let active = null;
  let activePattern = null;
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
  const readerReturn = document.createElement('a');
  readerReturn.className = 'comparison-return reader-return';
  readerReturn.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const navigation = window.navigation;
    const previousEntry = navigation?.entries().find(entry => entry.index === navigation.currentEntry.index - 1);
    const previousUrl = previousEntry?.url || document.referrer;
    const referrer = previousUrl && new URL(previousUrl);
    const reader = new URL(readerReturn.href);
    // A peer opened in a new tab or from a shared chart URL still has a working link.
    if (history.length > 1 && referrer && reader.origin === referrer.origin &&
        reader.pathname === referrer.pathname && reader.search === referrer.search) {
      event.preventDefault();
      history.back();
    }
  });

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

  function groupMembers(page) {
    // All previews of a group share its static source page, including across patients.
    const url = new URL(page.href);
    url.search = '';
    url.hash = '';
    if (!patternPages.has(url.href)) {
      const request = fetch(url).then(async response => {
        if (!response.ok) throw new Error('Pattern page unavailable');
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const rows = [...doc.querySelectorAll('.pattern-content .pattern-member[data-patient]')];
        if (rows.length < 3) throw new Error('Missing group members');
        return rows.map(row => {
          const peer = byId.get(row.dataset.patient);
          const chart = row.querySelector('.pattern-peer');
          const source = row.querySelector('.recordings a');
          const summary = row.querySelector('p');
          const step = chart && new URL(chart.getAttribute('href'), url).searchParams.get('step');
          if (!peer || !source || !summary || !step) throw new Error('Incomplete account');
          return { peer, step, summary: summary.textContent, source: source.cloneNode(true) };
        });
      }).catch(error => {
        patternPages.delete(url.href);
        throw error;
      });
      patternPages.set(url.href, request);
    }
    return patternPages.get(url.href);
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function previewRow(member) {
    const row = element('li', 'pattern-member');
    row.dataset.patient = member.peer.id;
    const name = member.peer.dataset.name;
    const link = element('a', 'preview-person pattern-peer', name);
    link.href = urlFor(member.peer, member.step);
    link.setAttribute('aria-label', 'Read ' + name + '’s finding');
    const recordings = element('div', 'recordings');
    recordings.append(member.source.cloneNode(true));
    row.append(link, element('p', 'member-summary', member.summary), recordings);
    return row;
  }

  async function loadPattern(panel) {
    const page = panel.querySelector('.pattern-page');
    const owner = panel.closest('.story-card');
    let close = panel.querySelector('.pattern-close');
    if (!close) {
      const meta = element('div', 'panel-meta');
      close = element('button', 'panel-close pattern-close');
      close.type = 'button';
      meta.append(element('span', 'label', 'Shared pattern · ' + panel.dataset.count + ' stories'), close);
      panel.prepend(meta, element('h4', 'preview-title', panel.getAttribute('aria-label')),
        element('p', 'preview-origin', 'From ' + owner.dataset.name + '’s story · ' + panel.dataset.stage));
    }
    close.textContent = history.state?.patternEntry === 'menu' ? 'Back to pattern list' : 'Back to finding';
    if (panel.querySelector('.pattern-content') || panel.getAttribute('aria-busy') === 'true') return;
    const notice = panel.querySelector('[role="status"]') || element('p', 'preview-status');
    notice.setAttribute('role', 'status');
    notice.textContent = 'Loading two other stories…';
    page.before(notice);
    panel.setAttribute('aria-busy', 'true');
    try {
      const members = await groupMembers(page);
      const others = members.filter(member => member.peer !== owner);
      if (others.length !== members.length - 1 || others.length < 2) throw new Error('Missing patient');
      const content = element('div', 'pattern-content');
      const label = others.length === 2 ? 'The two other stories' : 'Two of ' + others.length + ' other stories';
      const list = element('ul', 'pattern-members');
      list.append(...others.slice(0, 2).map(previewRow));
      content.append(element('h5', 'preview-heading', label), list);
      notice.replaceWith(content);
      if (activePattern === panel && document.activeElement === panel) {
        restorePreviewFocus(panel)?.scrollIntoView({block: 'nearest', behavior: 'instant'});
      }
    } catch {
      notice.textContent = 'The excerpts could not load. Read the accounts on the full pattern page.';
    } finally {
      panel.removeAttribute('aria-busy');
    }
  }

  function restorePreviewFocus(panel) {
    const saved = history.state?.previewFocus;
    let target;
    if (saved === 'full') target = panel.querySelector('.pattern-page');
    else if (saved) {
      const row = [...panel.querySelectorAll('.pattern-member')].find(item => item.dataset.patient === saved);
      target = row?.querySelector('.pattern-peer');
    }
    target?.focus({preventScroll: true});
    return target;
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
    readerReturn.remove();
    if (activePattern) showPattern(activePattern, false);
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
      if (connectionsOnly?.checked && !card.querySelector('.story-connections, .pattern-card')) return false;
      if (!words.length && treatment === 'all') return true;
      const data = indexedStory(card);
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
    const opener = history.state?.patternOpener;
    if (opener) focusOpener(opener.id, opener.menu);
  }

  function focusOpener(id, menu) {
    const selector = menu ? '.pattern-menu .pattern-jump' : '.event[open] .pattern-jump';
    const opener = [...(active?.querySelectorAll(selector) || [])].find(link => link.getAttribute('aria-controls') === id);
    if (!opener) return;
    const stage = opener.closest('details.pattern-stage');
    if (stage) stage.open = true;
    opener.focus();
  }

  function closePattern() {
    if (history.state?.patternEntry) {
      history.back();
    } else {
      const pattern = activePattern;
      select(active, pattern.dataset.step, 'replace');
      focusOpener(pattern.id, false);
    }
  }

  function showReaderReturn(url, event, summary) {
    const group = url.searchParams.get('via');
    if (!group) return;
    const panel = document.getElementById('pattern-' + active.id + '-' + group);
    if (!panel?.matches('.pattern-card') || panel.dataset.step !== event.dataset.step || !active.contains(panel)) return;
    const page = new URL(panel.querySelector('.pattern-page').href);
    page.search = '';
    const from = byId.get(url.searchParams.get('from'));
    if (from?.contains(document.getElementById('pattern-' + from.id + '-' + group))) {
      page.searchParams.set('from', from.id);
    }
    page.hash = 'member-' + active.id;
    readerReturn.href = page;
    readerReturn.textContent = 'Back to the pattern · ' + panel.getAttribute('aria-label');
    summary.after(readerReturn);
  }

  function scrollToPreview(panel) {
    const finding = panel.closest('.event');
    const top = panel.getBoundingClientRect().top;
    const entry = [...finding.querySelectorAll('.pattern-entry')].find(link => link.getAttribute('aria-controls') === panel.id);
    const source = [finding.querySelector('summary'), entry].find(node =>
      node && top - node.getBoundingClientRect().top < window.innerHeight * 0.48);
    const space = source ? top - source.getBoundingClientRect().top : Math.min(100, window.innerHeight * 0.16);
    // A shared fragment can receive one more native scroll after the chart opens.
    panel.style.scrollMarginTop = space + 'px';
    if (source) {
      source.scrollIntoView({block: 'start', behavior: 'instant'});
    } else {
      // Long medication accounts or multiple patterns can separate the source and preview.
      window.scrollBy({top: top - space, behavior: 'instant'});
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
      target = anchor.matches('.pattern-card') ? restorePreviewFocus(anchor) || anchor : anchor;
    } else if (event && (url.searchParams.has('step') && (!url.hash || event.contains(anchor)))) {
      target = event.querySelector('summary');
      if (history.state?.returnFrom) {
        const label = history.state.returnToPattern ? 'shared pattern' : 'comparison';
        returnLink.textContent = 'Return to ' + history.state.returnFrom + '’s ' + label;
        target.after(returnLink);
      } else {
        showReaderReturn(url, event, target);
      }
    }
    if (target) {
      target.focus({preventScroll: true});
      if (target === activePattern) scrollToPreview(target);
      else target.scrollIntoView({block: activePattern?.contains(target) ? 'nearest' : 'start', behavior: 'instant'});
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
      if (pattern === activePattern && inChart.href === location.href) {
        closePattern();
        return;
      }
      if (inChart.href !== location.href) {
        const menu = Boolean(link.closest('.pattern-menu'));
        history.replaceState({ ...history.state, ...currentFilters(), patternOpener: { id: pattern.id, menu } }, '', location.href);
        history.pushState({ ...currentFilters(), patternEntry: menu ? 'menu' : 'finding' }, '', inChart);
      }
      showCard(active, pattern.dataset.step);
      revealTarget(inChart);
      return;
    }
    if (link.classList.contains('connection-jump')) {
      if (openStep) url.searchParams.set('step', openStep);
      if (url.href !== location.href) history.pushState(currentFilters(), '', url);
      if (activePattern) showPattern(activePattern, false);
      returnLink.remove();
      readerReturn.remove();
      revealTarget(url);
      return;
    }
    const origin = urlFor(active, openStep);
    const source = link.closest('.pattern-card, .connection-card');
    origin.hash = source.id;
    const returnFrom = active.dataset.name;
    // A comparison can also be reached by scrolling. Save that exact return point.
    const isPattern = source.matches('.pattern-card');
    const patternEntry = isPattern ? history.state?.patternEntry : null;
    const peer = byId.get(url.searchParams.get('patient'));
    history.replaceState({ ...currentFilters(), patternEntry, previewFocus: isPattern ? peer.id : null }, '', origin);
    const step = url.searchParams.get('step');
    if (!matches.includes(peer)) restoreFilters(null);
    filter(peer, step);
    history.pushState({ ...currentFilters(), returnFrom, returnToPattern: isPattern }, '', url);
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
    if (event.target.closest('.pattern-close') && activePattern) {
      closePattern();
      return;
    }
    if (event.target.closest('.pattern-page') && activePattern && event.button === 0 &&
        !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      history.replaceState({ ...history.state, ...currentFilters(), previewFocus: 'full' }, '', location.href);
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
  // Native fragment traversal can focus its anchor after popstate dispatch.
  window.addEventListener('popstate', () => setTimeout(fromLocation, 0));
  browser.querySelectorAll('.pattern-card, .pattern-collection').forEach(node => node.hidden = true);
  browser.querySelectorAll('.pattern-jump').forEach(link => link.setAttribute('aria-expanded', 'false'));
  browser.classList.add('enhanced');
  document.querySelector('#story-controls').hidden = false;
  document.querySelector('#results-bar').hidden = false;
  fromLocation();
  // Native fragment scrolling and font swaps can move the source above the viewport.
  const initialTarget = document.activeElement;
  if (initialTarget?.matches('.connection-card, .story-connections, .pattern-card') && document.fonts) {
    const loaded = document.readyState === 'complete' || new Promise(done => window.addEventListener('load', done, {once: true}));
    Promise.all([loaded, document.fonts.ready]).then(() => requestAnimationFrame(() => {
      if (document.activeElement !== initialTarget) return;
      const bounds = initialTarget.getBoundingClientRect();
      if (initialTarget === activePattern && bounds.bottom > 0 && bounds.top < window.innerHeight) scrollToPreview(initialTarget);
      else if (bounds.top < 0) initialTarget.scrollIntoView({block: 'start', behavior: 'instant'});
    }));
  }
})();
