(() => {
  const reader = document.querySelector('.pattern-reader');
  if (!reader) return;
  const group = reader.dataset.group;
  const list = reader.querySelector('.pattern-members');
  const rows = [...list.children];
  const from = new URL(location.href).searchParams.get('from');
  const origin = rows.find(row => row.dataset.patient === from);

  // Leave legacy member fragments as ordinary bookmarks unless a chart supplies an origin.
  if (origin) {
    const aside = reader.querySelector('.reader-origin');
    aside.querySelector('ul').append(origin);
    aside.hidden = false;
    reader.classList.add('has-origin');
    reader.querySelector('.reader-total').hidden = false;
    reader.querySelector('#reader-count').textContent = list.children.length + ' other stories';

    const back = origin.querySelector('.pattern-peer');
    const chart = new URL(back.href);
    chart.hash = 'pattern-' + from + '-' + group;
    back.href = chart.href;
    back.classList.replace('pattern-peer', 'reader-back');
    back.textContent = 'Back to ' + origin.querySelector('strong').textContent + '’s finding';

    // Native back preserves the chart's search and expanded finding on the original visit.
    // A shared URL, a new tab or a visit from another peer can use the link itself.
    const previous = document.referrer && new URL(document.referrer);
    const lastEntry = window.navigation?.entries().find(e => e.index === window.navigation.currentEntry.index - 1);
    const cameFromChart = previous && previous.origin === chart.origin && previous.pathname === chart.pathname
      && previous.search === chart.search;
    const verifiedEntry = lastEntry && lastEntry.url === chart.href;
    if (verifiedEntry || (!window.navigation && cameFromChart && history.length > 1)) {
      back.addEventListener('click', event => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        history.back();
      });
    }
  }

  const current = location.hash && document.getElementById(location.hash.slice(1));
  for (const row of list.children) {
    const link = row.querySelector('.pattern-peer');
    const url = new URL(link.href);
    url.searchParams.set('via', group);
    if (origin) url.searchParams.set('from', from);
    link.href = url.href;
    if (row === current) link.focus({ preventScroll: true });
  }
  list.addEventListener('click', event => {
    const link = event.target.closest('.pattern-peer');
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const returning = new URL(location.href);
    returning.hash = link.closest('.pattern-member').id;
    history.replaceState(history.state, '', returning);
  });
})();
