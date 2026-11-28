function createJournalFeed({ node, button, link, load, store, isSaved, toggleSave }) {
  const get = id => document.getElementById(id);
  const subjectMenu = get('feedSubject'), journalMenu = get('feedJournal');
  const follows = new Set(load('followedJournals', []));
  const allTopics = new Set(feedTopics.map(t => t.id));
  const formatDate = value => {
    const [year, month, day] = value.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', {
      year: 'numeric', month: month ? 'short' : undefined, day: day ? 'numeric' : undefined, timeZone: 'UTC'
    }).format(new Date(Date.UTC(year, (month || 1) - 1, day || 1)));
  };
  subjectMenu.add(new Option('All subjects', ''));
  for (const topic of feedTopics) subjectMenu.add(new Option(topic.label, topic.id));
  let papers = [], status = '', shown = 25, requested = false;
  let view = 'papers', publisher = null;
  const viewButtons = { papers: get('browsePapers'), journals: get('browseJournals'), publishers: get('browsePublishers') };
  const countLabel = (count, noun) => count + ' ' + noun + (count === 1 ? '' : 's');

  function setFeed(data) {
    if (!Array.isArray(data?.papers) || !data.papers.length) throw Error('Empty feed');
    const next = data.papers.filter(p => p.title && p.journal && Array.isArray(p.subjects)
      && p.subjects.some(id => allTopics.has(id)) && /^\d{4}(?:-\d{2}){0,2}$/.test(p.date)
      && (Atlas.doi(p.doi) || Atlas.url(p.publisherUrl)));
    if (!next.length) throw Error('No journal records');
    papers = next.map(p => ({
      ...p, year: Number(p.date.slice(0,4)), journalKey: Atlas.norm(p.journal), inferredSubjects: p.subjects,
      publisherKey: Atlas.norm(p.publisher) || '@unreported',
      sources: [p.source], publisherUrl: Atlas.doiLink(p.doi) || Atlas.url(p.publisherUrl)
    })).sort((a,b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
    status = data.updated ? 'Updated ' + formatDate(data.updated) : 'Selected papers from publishers';
    if (data.partial?.length) status += ' · Incomplete refresh from ' + data.partial.join(' and ');
    updateJournals();
  }
  function bySubject() {
    return subjectMenu.value ? papers.filter(p => p.subjects.includes(subjectMenu.value)) : papers;
  }
  function scopedPapers() {
    const subjectPapers = bySubject();
    return publisher ? subjectPapers.filter(p => p.publisherKey === publisher.key) : subjectPapers;
  }
  function updateJournals() {
    const current = journalMenu.value, names = new Map();
    for (const p of scopedPapers()) if (!names.has(p.journalKey)) names.set(p.journalKey, p.journal);
    journalMenu.replaceChildren();
    journalMenu.add(new Option('All journals', ''));
    if (follows.size || current === '@following') journalMenu.add(new Option('Followed journals', '@following'));
    for (const [key, name] of [...names].sort((a,b) => a[1].localeCompare(b[1]))) journalMenu.add(new Option(name, key));
    journalMenu.value = current === '@following' || names.has(current) ? current : '';
  }
  function row(paper) {
    const article = node('article', undefined, 'feedPaper'), content = node('div');
    const meta = node('div', undefined, 'feedMeta');
    const date = node('time', formatDate(paper.date)); date.setAttribute('datetime', paper.date);
    meta.append(node('span', paper.journal), date);
    const title = node('h2'); title.append(link(paper.title, paper.publisherUrl));
    content.append(meta, title);
    if (paper.authors) {
      const names = paper.authors.split(';').map(n => n.trim()).filter(Boolean);
      content.append(node('p', names.slice(0,3).join(', ') + (names.length > 3 ? ' et al.' : ''), 'feedAuthors'));
    }
    const saved = isSaved(paper);
    const save = button(saved ? 'Saved' : 'Save', () => {
      if (!toggleSave(paper)) get('feedUpdated').textContent = 'Saved for this tab. Browser storage is unavailable.';
    }, 'outline feedSave');
    save.setAttribute('aria-pressed', String(saved));
    save.setAttribute('aria-label', (saved ? 'Remove from saved: ' : 'Save paper: ') + paper.title);
    article.append(content, save);
    return article;
  }
  function openView(next, scope = null, journal = '') {
    view = next;
    publisher = scope;
    shown = 25;
    get('publicationSearch').value = '';
    updateJournals();
    journalMenu.value = journal;
    draw();
  }
  function drawDirectory() {
    const journals = view === 'journals', entries = new Map();
    for (const paper of scopedPapers()) {
      const publisherName = paper.publisher?.trim() || 'Publisher unreported';
      const key = journals ? paper.journalKey : paper.publisherKey;
      if (!entries.has(key)) entries.set(key, {
        key, name: journals ? paper.journal : publisherName, papers: 0, related: new Map()
      });
      const entry = entries.get(key);
      entry.papers++;
      entry.related.set(journals ? paper.publisherKey : paper.journalKey, journals ? publisherName : paper.journal);
    }
    const query = Atlas.norm(get('publicationSearch').value);
    const matches = [...entries.values()].filter(entry => !query ||
      Atlas.norm(entry.name).includes(query) || [...entry.related.values()].some(name => Atlas.norm(name).includes(query)));
    matches.sort((a,b) => Number(a.key === '@unreported') - Number(b.key === '@unreported') || a.name.localeCompare(b.name));
    const missing = !journals && matches.some(entry => entry.key === '@unreported');
    get('feedCount').textContent = countLabel(matches.length - Number(missing), journals ? 'journal' : 'publisher') +
      (missing ? ' · Includes papers with unreported publisher in a separate row' : '') +
      ' · ' + countLabel(matches.reduce((n, entry) => n + entry.papers, 0), 'paper');
    const list = get('feedPapers');
    list.replaceChildren();
    for (const entry of matches.slice(0, shown)) {
      const row = node('article', undefined, 'publicationRow'), info = node('div');
      const select = () => journals ? openView('papers', publisher, entry.key) : openView('journals', { key: entry.key, name: entry.name });
      const name = button(entry.name, select, 'publicationName');
      name.setAttribute('aria-label', (journals ? 'Open papers in ' : 'Browse journals from ') + entry.name);
      const related = journals ? [...entry.related.values()].sort().join(' · ') : countLabel(entry.related.size, 'journal');
      info.append(name, node('p', related + ' · ' + countLabel(entry.papers, 'paper'), 'publicationMeta'));
      row.append(info);
      if (!journals) {
        const all = button('View papers', () => openView('papers', { key: entry.key, name: entry.name }), 'textBtn');
        all.setAttribute('aria-label', 'View papers from ' + entry.name);
        row.append(all);
      }
      list.append(row);
    }
    if (!matches.length) list.append(node('p', 'No matching entries. Try another name or subject.'));
    get('feedMore').textContent = journals ? 'Show more journals' : 'Show more publishers';
    get('feedMore').hidden = matches.length <= shown;
  }
  function draw() {
    const browsing = view !== 'papers';
    for (const [key, control] of Object.entries(viewButtons)) control.setAttribute('aria-pressed', String(view === key));
    get('feedTitle').textContent = browsing ? (view === 'journals' ? 'Journals' : 'Publishers') : 'Recent papers';
    get('journalControl').hidden = browsing;
    get('directorySearchControl').hidden = !browsing;
    get('catalogueLink').hidden = !browsing;
    get('catalogueTarget').href = view === 'publishers' ? './catalog.html#publishers' : './catalog.html';
    get('publicationSearch').placeholder = view === 'journals' ? 'Journal or publisher name' : 'Publisher or journal name';
    get('publisherScope').hidden = !publisher;
    get('publisherScopeName').textContent = publisher?.name || '';
    get('feedUpdated').textContent = status;
    const journal = journalMenu.value, follow = get('followJournal');
    follow.hidden = browsing || !journal || journal === '@following';
    if (browsing) { drawDirectory(); return; }
    get('feedMore').textContent = 'Show more papers';
    follow.textContent = follows.has(journal) ? 'Unfollow journal' : 'Follow journal';
    follow.setAttribute('aria-pressed', String(follows.has(journal)));
    const filtered = scopedPapers().filter(p => !journal || (journal === '@following' ? follows.has(p.journalKey) : p.journalKey === journal));
    const journalCount = new Set(filtered.map(p => p.journalKey)).size;
    get('feedCount').textContent = filtered.length + (filtered.length === 1 ? ' paper' : ' papers') + ' · ' + journalCount + (journalCount === 1 ? ' journal' : ' journals');
    const list = get('feedPapers');
    list.replaceChildren(...filtered.slice(0, shown).map(row));
    if (!filtered.length) list.append(node('p', journal === '@following' ? 'Choose a journal and select Follow journal to add its papers here.' : 'No papers in this selection. Choose another subject or journal.'));
    get('feedMore').hidden = filtered.length <= shown;
  }
  for (const [key, control] of Object.entries(viewButtons)) control.onclick = () => openView(key);
  get('clearPublisher').onclick = () => openView(view, null, journalMenu.value);
  get('publicationSearch').oninput = () => { shown = 25; drawDirectory(); };
  subjectMenu.onchange = () => { shown = 25; updateJournals(); draw(); };
  journalMenu.onchange = () => { shown = 25; draw(); };
  get('followJournal').onclick = () => {
    const journal = journalMenu.value;
    if (!journal || journal === '@following') return;
    if (follows.has(journal)) follows.delete(journal); else follows.add(journal);
    const persisted = store('followedJournals', [...follows]);
    updateJournals(); draw();
    if (!persisted) get('feedUpdated').textContent = 'Journal preferences apply to this tab. Browser storage is unavailable.';
  };
  get('feedMore').onclick = () => { shown += 25; draw(); };
  setFeed(initialFeed);
  async function refresh() {
    try {
      const response = await fetch('./journal-feed.json', { cache: 'no-cache', signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw Error('Feed unavailable');
      setFeed(await response.json());
    } catch {
      status = initialFeed.updated ? 'Offline copy · Updated ' + formatDate(initialFeed.updated) : 'Daily feed unavailable · Showing the publisher selection';
      requested = false;
    }
    draw();
  }
  return { show() {
    draw();
    if (!requested && /^https?:$/.test(location.protocol)) {
      requested = true; get('feedUpdated').textContent = 'Loading the latest papers…'; refresh();
    }
  }};
}
