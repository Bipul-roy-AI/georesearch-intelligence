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

  function setFeed(data) {
    if (!Array.isArray(data?.papers) || !data.papers.length) throw Error('Empty feed');
    const next = data.papers.filter(p => p.title && p.journal && Array.isArray(p.subjects)
      && p.subjects.some(id => allTopics.has(id)) && /^\d{4}(?:-\d{2}){0,2}$/.test(p.date)
      && (Atlas.doi(p.doi) || Atlas.url(p.publisherUrl)));
    if (!next.length) throw Error('No journal records');
    papers = next.map(p => ({
      ...p, year: Number(p.date.slice(0,4)), journalKey: Atlas.norm(p.journal), inferredSubjects: p.subjects,
      sources: [p.source], publisherUrl: Atlas.doiLink(p.doi) || Atlas.url(p.publisherUrl)
    })).sort((a,b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
    status = data.updated ? 'Updated ' + formatDate(data.updated) : 'Selected papers from publishers';
    if (data.partial?.length) status += ' · Incomplete refresh from ' + data.partial.join(' and ');
    updateJournals();
  }
  function bySubject() {
    return subjectMenu.value ? papers.filter(p => p.subjects.includes(subjectMenu.value)) : papers;
  }
  function updateJournals() {
    const current = journalMenu.value, names = new Map();
    for (const p of bySubject()) if (!names.has(p.journalKey)) names.set(p.journalKey, p.journal);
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
  function draw() {
    const journal = journalMenu.value, follow = get('followJournal');
    follow.hidden = !journal || journal === '@following';
    follow.textContent = follows.has(journal) ? 'Unfollow journal' : 'Follow journal';
    follow.setAttribute('aria-pressed', String(follows.has(journal)));
    const filtered = bySubject().filter(p => !journal || (journal === '@following' ? follows.has(p.journalKey) : p.journalKey === journal));
    const journalCount = new Set(filtered.map(p => p.journalKey)).size;
    get('feedUpdated').textContent = status;
    get('feedCount').textContent = filtered.length + (filtered.length === 1 ? ' paper' : ' papers') + ' · ' + journalCount + (journalCount === 1 ? ' journal' : ' journals');
    const list = get('feedPapers');
    list.replaceChildren(...filtered.slice(0, shown).map(row));
    if (!filtered.length) list.append(node('p', journal === '@following' ? 'Choose a journal and select Follow journal to add its papers here.' : 'No papers in this selection. Choose another subject or journal.'));
    get('feedMore').hidden = filtered.length <= shown;
  }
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
