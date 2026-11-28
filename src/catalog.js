(() => {
  const el = id => document.getElementById(id);
  const add = (tag, text, parent) => {
    const child = document.createElement(tag);
    if (text) child.textContent = text;
    parent.append(child);
    return child;
  };
  const data = window.FieldAtlasCatalogue;
  if (!data?.journals?.length) {
    el('edition').textContent = 'The catalogue is unavailable here. ';
    const source = add('a','Open the DOAJ directory',el('edition'));
    source.href = 'https://doaj.org/search/journals';
    return;
  }
  const norm = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const rows = data.journals.map(row => ({
    ...row, key: norm(row.publisher) || '@unreported',
    search: norm([row.title,row.publisher,...row.issns,...row.issns.map(i => i.replaceAll('-',''))].join(' '))
  })).sort((a,b) => a.title.localeCompare(b.title));
  const count = (n, one) => n.toLocaleString('en-GB') + ' ' + one + (n === 1 ? '' : 's');
  const external = (text, url, parent) => {
    if (!/^https?:\/\//i.test(url || '')) return add('span',text,parent);
    const a = add('a',text,parent); a.href=url; a.target='_blank'; a.rel='noopener noreferrer'; return a;
  };
  const source = el('edition');
  source.textContent = '';
  external('Directory of Open Access Journals','https://doaj.org/docs/journal-csv',source);
  source.append(document.createTextNode(' · Catalogue retrieved ' + data.retrieved));
  el('subject').add(new Option('All fields',''));
  el('subject').add(new Option('All Field Atlas subjects','@all'));
  for (const topic of catalogTopics) el('subject').add(new Option(topic.label,topic.id));
  let view = location.hash === '#publishers' ? 'publishers' : 'journals';
  let scope = null, limit = 50;
  function render() {
    const q = norm(el('query').value), subject = el('subject').value;
    const filtered = rows.filter(j => (!scope || j.key === scope.key) && (!q || j.search.includes(q)) &&
      (!subject || (subject === '@all' ? j.subjects.length > 0 : j.subjects.includes(subject))));
    const publishers = new Map();
    for (const j of filtered) {
      if (!publishers.has(j.key)) publishers.set(j.key,{key:j.key, name:j.publisher || 'Publisher unreported', total:0});
      publishers.get(j.key).total++;
    }
    const grouped = view === 'publishers';
    const entries = grouped ? [...publishers.values()].sort((a,b) => a.name.localeCompare(b.name)) : filtered;
    el('count').textContent = count(filtered.length,'journal') + ' · ' + count(publishers.size - Number(publishers.has('@unreported')),'named publisher');
    el('scope').hidden = !scope; el('selected').textContent = scope?.name || '';
    el('journals').setAttribute('aria-pressed',String(!grouped));el('publishers').setAttribute('aria-pressed',String(grouped));
    const list = el('list'); list.replaceChildren();
    for (const entry of entries.slice(0,limit)) {
      const article = add('article','',list), h = add('h2','',article);
      if (grouped) {
        const b = add('button',entry.name,h); b.className='name';
        b.onclick = () => { scope=entry; view='journals'; el('query').value=''; limit=50; render(); };
        add('p',count(entry.total,'journal'),article).className='meta';
      } else {
        external(entry.title,entry.url || entry.record,h);
        const meta = add('p',[entry.publisher || 'Publisher unreported',entry.issns.length ? 'ISSN ' + entry.issns.join(' / ') : ''].filter(Boolean).join(' · '),article);
        meta.className='meta'; if (entry.record) external('DOAJ record',entry.record,meta);
      }
    }
    if (!entries.length) add('p','No matching entries. Try another subject or search term.',list);
    el('more').hidden = entries.length <= limit;
  }
  for (const mode of ['journals','publishers']) el(mode).onclick = () => { view=mode; scope=null; limit=50; render(); };
  el('clear').onclick=()=>{scope=null;limit=50;render();}; el('more').onclick=()=>{limit+=50;render();};
  el('subject').onchange=el('query').oninput=()=>{limit=50;render();};
  render();
})();
