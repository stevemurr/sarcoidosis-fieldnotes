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
      const evidence = [...node.querySelectorAll('.course-drug, .course-response, .course-status, .course-claim')].map(item => item.textContent);
      evidence.push(node.dataset.statusLabel || '');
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
  const reading = new WeakMap();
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

  function readingUrl(card, step) {
    const url = urlFor(card, step);
    if (!step && reading.get(card)?.view === 'meds') url.searchParams.set('view', 'meds');
    return url;
  }

  function shareLink(step, section) {
    const permalink = active.querySelector('.permalink');
    const url = readingUrl(active, step);
    if (section) url.hash = section.id;
    const plural = section?.classList.contains('story-connections');
    let label = step ? 'finding' : 'story';
    if (!step && url.searchParams.has('view')) label = 'medication history';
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
      const heading = element('h4', 'preview-title', panel.getAttribute('aria-label'));
      heading.tabIndex = -1;
      meta.append(element('span', 'label', 'Shared pattern · ' + panel.dataset.count + ' stories'));
      panel.prepend(meta, heading,
        element('p', 'preview-origin', 'From ' + owner.dataset.name + '’s story · ' + panel.dataset.stage));
      page.after(close);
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
      if (activePattern === panel && document.activeElement === panel.querySelector('.preview-title')) {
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
    pattern.closest('.event').classList.toggle('pattern-current', open);
    const owner = pattern.closest('.story-card');
    for (const link of owner.querySelectorAll('.pattern-jump')) {
      if (link.getAttribute('aria-controls') === pattern.id) link.setAttribute('aria-expanded', String(open));
    }
    activePattern = open ? pattern : null;
    if (open) loadPattern(pattern);
  }

  function showView(card, view, step) {
    const state = reading.get(card);
    state.view = view;
    const tablist = card.querySelector('.story-tabs');
    tablist.hidden = false;
    for (const tab of tablist.querySelectorAll('[role="tab"]')) {
      const selected = tab.dataset.view === view;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    }
    const panel = card.querySelector('.story-panel[data-view="' + view + '"]');
    const rows = [...panel.querySelectorAll('.event')];
    let selected = rows.find(row => row.dataset.step === step);
    if (!selected && !state.visited.has(view)) {
      selected = rows.find(row => row.dataset.step === card.dataset.defaultStep) || rows[0];
    }
    state.visited.add(view);
    if (selected) {
      selected.open = true;
      state.last[view] = selected.dataset.step;
    }
  }

  function showCard(card, step, saved, requestedView) {
    returnLink.remove();
    readerReturn.remove();
    if (activePattern) showPattern(activePattern, false);
    if (active !== card) {
      if (active) { active.hidden = true; active.open = false; }
      if (card) { card.hidden = false; card.open = true; }
    }
    active = card;
    if (card) {
      picker.value = card.id;
      if (!reading.has(card)) reading.set(card, {view: 'story', last: {}, visited: new Set()});
      const state = reading.get(card);
      if (saved?.patient === card.id) {
        state.view = saved.view;
        state.last = {...saved.last};
        state.visited = new Set(saved.visited);
        for (const row of card.querySelectorAll('.event')) row.open = saved.open.includes(row.dataset.step);
      }
      const target = step && [...card.querySelectorAll('.event')].find(row => row.dataset.step === step);
      const view = target?.closest('.story-panel').dataset.view || requestedView || state.view;
      showView(card, view, target?.dataset.step);
      shareLink(target?.dataset.step);
    }
    const position = matches.indexOf(card);
    previous.disabled = position <= 0;
    next.disabled = position < 0 || position >= matches.length - 1;
    document.querySelector('#no-stories').hidden = matches.length > 0;
    document.querySelector('#story-count').textContent =
      matches.length ? 'Story ' + (position + 1) + ' of ' + matches.length : '0 stories';
  }

  function currentFilters() {
    const state = reading.get(active);
    const chart = state && {patient: active.id, view: state.view, last: {...state.last},
      visited: [...state.visited], open: [...active.querySelectorAll('.event[open]')].map(row => row.dataset.step)};
    return { search: search.value, contextOnly: contextOnly.checked, treatment: treatmentFilter?.value || 'all', connected: connectionsOnly?.checked || false, chart };
  }

  function restoreFilters(state) {
    search.value = state?.search || '';
    contextOnly.checked = state?.contextOnly === true;
    if (connectionsOnly) connectionsOnly.checked = state?.connected === true;
    if (treatmentFilter) treatmentFilter.value = state?.treatment || 'all';
  }

  function select(card, step, mode, saved, view) {
    showCard(card, step, saved, view);
    if (!mode) return;
    const url = card ? readingUrl(card, step) : new URL(location.pathname, location.href);
    if (url.href !== location.href || mode === 'replace') history[mode + 'State'](currentFilters(), '', url);
  }

  function filter(requested, step, mode, saved, view) {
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
    select(selected, step || suggestedSteps.get(selected), mode, saved, view);
  }

  function fromLocation() {
    const url = new URL(location.href);
    const anchor = document.getElementById(url.hash.slice(1));
    const requested = byId.get(url.searchParams.get('patient')) || anchor?.closest('.story-card') || byId.get('dan-frank');
    const local = requested.contains(anchor) ? anchor : null;
    const step = local?.closest('.event')?.dataset.step || url.searchParams.get('step');
    const view = local?.closest('.story-panel')?.dataset.view || (url.searchParams.get('view') === 'meds' ? 'meds' : undefined);
    restoreFilters(history.state);
    filter(requested, step, null, history.state?.chart, view);
    revealTarget(url);
    const opener = history.state?.patternOpener;
    if (opener) focusOpener(opener.id, opener.menu);
    if (!history.state?.chart && active) history.replaceState({...history.state, ...currentFilters()}, '', url);
  }

  function focusOpener(id, menu) {
    const selector = menu ? '.pattern-menu .pattern-jump' : '.event[open] .pattern-jump';
    const opener = [...(active?.querySelectorAll(selector) || [])].find(link => link.getAttribute('aria-controls') === id);
    if (!opener) return;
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

  function revealTarget(url) {
    if (!active) return;
    const anchor = document.getElementById(url.hash.slice(1));
    const state = reading.get(active);
    const step = anchor?.closest('.event')?.dataset.step || url.searchParams.get('step') || state.last[state.view];
    const event = [...active.querySelectorAll('.event[open]')].find(row => row.dataset.step === step);
    let target;
    if (anchor && active.contains(anchor) && anchor.matches('.story-connections, .connection-card, .pattern-card')) {
      if (anchor.matches('.pattern-card')) showPattern(anchor, true);
      shareLink(event?.dataset.step, anchor);
      target = anchor.matches('.pattern-card') ? restorePreviewFocus(anchor) || anchor.querySelector('.preview-title') : anchor;
    } else if (anchor && active.contains(anchor) && anchor.matches('.treatment-path, .story-panel')) {
      target = anchor.closest('.story-panel');
    } else if (event && (!anchor || event.contains(anchor)) && (url.searchParams.has('step') || anchor)) {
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
      target.scrollIntoView({block: 'start', behavior: 'instant'});
    }
  }

  function followConnection(link) {
    const url = new URL(link.href);
    const state = reading.get(active);
    const openStep = link.closest('.event')?.dataset.step || state.last[state.view];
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
    const origin = readingUrl(active, openStep);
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

  function activateTab(tab) {
    const view = tab.dataset.view;
    if (reading.get(active).view !== view) {
      if (activePattern) showPattern(activePattern, false);
      returnLink.remove();
      readerReturn.remove();
      showView(active, view);
      shareLink();
      history.pushState(currentFilters(), '', readingUrl(active));
    }
    tab.focus({preventScroll: true});
    const bar = tab.closest('.story-tabs');
    const bounds = bar.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight / 2) {
      bar.scrollIntoView({block: 'start', behavior: 'instant'});
    }
  }

  browser.addEventListener('keydown', event => {
    const tab = event.target.closest('.story-tab');
    if (!tab) return;
    const tabs = [...tab.closest('.story-tabs').querySelectorAll('.story-tab')];
    const index = tabs.indexOf(tab);
    let nextIndex;
    switch (event.key) {
      case 'ArrowRight': nextIndex = (index + 1) % tabs.length; break;
      case 'ArrowLeft': nextIndex = (index - 1 + tabs.length) % tabs.length; break;
      case 'Home': nextIndex = 0; break;
      case 'End': nextIndex = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    activateTab(tabs[nextIndex]);
  });

  let related = [];
  function highlightLinks(target) {
    for (const node of related) node.classList.remove('pattern-related');
    related = [];
    const jump = target?.closest?.('.pattern-jump');
    const summary = target?.closest?.('.event > summary');
    if ((!jump && !summary) || !active?.contains(target)) return;
    const panelId = jump?.getAttribute('aria-controls');
    const row = summary?.parentElement || document.getElementById(panelId)?.closest('.event');
    if (!row) return;
    const links = [...active.querySelectorAll('.pattern-jump')].filter(link => panelId
      ? link.getAttribute('aria-controls') === panelId
      : link.dataset.step === row.dataset.step);
    if (links.length) {
      related = [row, ...links];
      for (const node of related) node.classList.add('pattern-related');
    }
  }
  browser.addEventListener('pointerover', event => {
    if (event.pointerType === 'mouse') highlightLinks(event.target);
  });
  browser.addEventListener('pointerleave', () => highlightLinks(document.activeElement));
  browser.addEventListener('focusin', event => highlightLinks(event.target));
  browser.addEventListener('focusout', event => highlightLinks(event.relatedTarget));

  browser.addEventListener('click', event => {
    const tab = event.target.closest('.story-tab');
    if (tab && active) {
      activateTab(tab);
      return;
    }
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
    const summary = event.target.closest('.event > summary');
    if (!summary || !active) return;
    event.preventDefault();
    if (activePattern) showPattern(activePattern, false);
    returnLink.remove();
    readerReturn.remove();
    const node = summary.parentElement;
    node.open = !node.open;
    const state = reading.get(active);
    const panel = node.closest('.story-panel');
    const last = node.open ? node : panel.querySelector('.event[open]');
    const step = last?.dataset.step;
    state.last[state.view] = step;
    shareLink(step);
    history.pushState(currentFilters(), '', readingUrl(active, step));
  });
  // Native fragment traversal can focus its anchor after popstate dispatch.
  window.addEventListener('popstate', () => setTimeout(fromLocation, 0));
  for (const card of cards) { card.hidden = true; card.open = false; }
  browser.querySelectorAll('.pattern-card, .pattern-collection').forEach(node => node.hidden = true);
  browser.querySelectorAll('.pattern-jump').forEach(link => link.setAttribute('aria-expanded', 'false'));
  browser.classList.add('enhanced');
  document.querySelector('#story-controls').hidden = false;
  document.querySelector('#results-bar').hidden = false;
  fromLocation();
  // Native fragment scrolling and font swaps can move the source above the viewport.
  const initialTarget = document.activeElement;
  if (initialTarget?.matches('.connection-card, .story-connections, .preview-title') && document.fonts) {
    const loaded = document.readyState === 'complete' || new Promise(done => window.addEventListener('load', done, {once: true}));
    Promise.all([loaded, document.fonts.ready]).then(() => requestAnimationFrame(() => {
      if (document.activeElement !== initialTarget) return;
      const bounds = initialTarget.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) initialTarget.scrollIntoView({block: 'start', behavior: 'instant'});
    }));
  }
})();
