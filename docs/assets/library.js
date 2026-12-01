const filters = [...document.querySelectorAll('.tab')];
const articles = [...document.querySelectorAll('.entry')];
const search = document.querySelector('#search');
const more = document.querySelector('#more');
const status = document.querySelector('#result-count');
const empty = document.querySelector('#empty');
const params = new URLSearchParams(location.search);
let selected = filters.some(f => f.dataset.type === params.get('view')) ? params.get('view') : 'all';
let visible = 12;
search.value = params.get('q') || '';
function render(updateUrl) {
  const query = search.value.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const matches = articles.filter(article => {
    const text = (article.textContent + ' ' + article.dataset.terms).toLowerCase();
    return (selected === 'all' || selected === article.dataset.type) && words.every(word => text.includes(word));
  });
  articles.forEach(article => {article.hidden = true;});
  matches.slice(0, visible).forEach(article => {article.hidden = false;});
  for (const filter of filters) filter.setAttribute('aria-pressed', String(selected === filter.dataset.type));
  status.textContent = matches.length + (matches.length === 1 ? ' post' : ' posts');
  empty.hidden = matches.length !== 0;
  more.hidden = matches.length <= visible;
  if (updateUrl) {
    const url = new URL(location.href);
    if (selected === 'all') url.searchParams.delete('view');
    else url.searchParams.set('view', selected);
    if (query) url.searchParams.set('q', search.value.trim());
    else url.searchParams.delete('q');
    url.hash = 'findings';
    history.replaceState(null, '', url);
  }
}
filters.forEach(filter => filter.addEventListener('click', () => {
  selected = filter.dataset.type; visible = 12; render(true);
}));
search.addEventListener('input', () => {visible = 12; render(true);});
more.addEventListener('click', () => {visible += 12; render(false);});
document.querySelector('.tools').hidden = false;
render(false);
