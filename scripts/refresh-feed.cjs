'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const topics = require('../src/feed-topics.json');
const selection = require('../src/feed-selection.json');
const taxonomy = ['subjects.js', 'core.js'].map(name => fs.readFileSync(path.join(root, 'src', name), 'utf8')).join('\n');
const { Atlas, PaperSubjects } = vm.runInNewContext(taxonomy + '\n;({ Atlas, PaperSubjects })', { URL });
const pageSize = 100;
const maxPages = 5;

function plain(value) {
  return String(value || '').replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g,
    x => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' })[x])
    .replace(/\s+/g, ' ').trim();
}

function crossrefDate(work) {
  const dates = ['published-online', 'published-print', 'published', 'issued']
    .map(key => work[key]?.['date-parts']?.[0]).filter(parts => Array.isArray(parts) && parts.length);
  // Preserve month-only and year-only precision in the displayed metadata.
  const values = dates.map(parts => parts.map(n => String(n).padStart(2, '0')).join('-'));
  const precise = values.filter(value => !values.some(other => other.length > value.length && other.startsWith(value + '-')));
  return precise.sort()[0] || '';
}

function crossrefPaper(work) {
  if (work.type !== 'journal-article') return null;
  return {
    doi: Atlas.doi(work.DOI), title: plain(work.title?.[0]), date: crossrefDate(work),
    journal: plain(work['container-title']?.[0]), publisher: plain(work.publisher), issns: work.ISSN || [],
    authors: (work.author || []).map(a => a.name || [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean).join('; '),
    evidence: [plain(work.abstract), ...(work.subject || [])], source: 'Crossref'
  };
}

function openAlexPaper(work) {
  const location = [work.primary_location, ...(work.locations || [])].find(x => x?.source?.type === 'journal');
  if (!location || !['article', 'review'].includes(work.type)) return null;
  const source = location.source;
  const abstract = [];
  for (const [word, positions] of Object.entries(work.abstract_inverted_index || {})) {
    for (const position of positions) if (position >= 0 && position < 4000) abstract[position] = word;
  }
  return {
    doi: Atlas.doi(work.doi), title: plain(work.display_name), date: work.publication_date,
    journal: plain(source.display_name), publisher: plain(source.host_organization_name),
    issns: source.issn || [], authors: (work.authorships || []).map(a => a.author?.display_name).filter(Boolean).join('; '),
    publisherUrl: Atlas.url(location.landing_page_url) || Atlas.url(work.id), recordUrl: Atlas.url(work.id),
    evidence: [abstract.join(' '), ...(work.topics || []).map(t => t.display_name), ...(work.keywords || []).map(k => k.display_name)],
    source: 'OpenAlex'
  };
}

function classify(paper, from, until) {
  if (!paper?.title || !paper.journal || !(paper.doi || paper.publisherUrl)) return null;
  if (!/^\d{4}(?:-\d{2}){0,2}$/.test(paper.date || '')) return null;
  if (paper.date < from.slice(0, paper.date.length) || paper.date > until.slice(0, paper.date.length)) return null;
  const { evidence, ...record } = paper;
  const subjects = feedSubjects(paper.title, [...evidence, paper.journal]);
  return subjects.length ? { ...record, subjects } : null;
}

function feedSubjects(title, keywords) {
  const labels = PaperSubjects.expanded(PaperSubjects.infer({ title, keywords }));
  if (labels.has('flood-model') || labels.has('river-hydraulics')) labels.add('hydraulic-model');
  if (labels.has('geoai')) labels.add('gis');
  return topics.map(t => t.id).filter(id => labels.has(id));
}

function mergePapers(papers) {
  const unique = new Map();
  const idsByTitle = new Map();
  const fingerprint = paper => Atlas.norm(paper.title) + '|' + Atlas.norm(paper.journal) + '|' + String(paper.date).slice(0, 4);
  for (const paper of papers) if (paper.doi) idsByTitle.set(fingerprint(paper), paper.doi);
  for (const paper of papers) {
    const key = paper.doi || idsByTitle.get(fingerprint(paper)) || paper.recordUrl || fingerprint(paper);
    const previous = unique.get(key);
    if (!previous) { unique.set(key, { ...paper }); continue; }
    previous.subjects = [...new Set([...previous.subjects, ...paper.subjects])];
    for (const field of ['doi', 'authors', 'publisher', 'publisherUrl', 'recordUrl']) if (!previous[field] && paper[field]) previous[field] = paper[field];
    if (previous.date.startsWith(paper.date) || paper.date.startsWith(previous.date)) {
      if (paper.date.length > previous.date.length) previous.date = paper.date;
    }
  }
  return [...unique.values()].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

async function request(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'FieldAtlas/2 (https://github.com/Bipul-roy-AI/georesearch-intelligence)', Accept: 'application/json' },
        signal: AbortSignal.timeout(30000)
      });
      if (response.ok) return response.json();
      if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 2) return { error: 'HTTP ' + response.status };
      const retry = Number(response.headers.get('Retry-After'));
      await wait(Math.min(60000, Math.max(2000 * (attempt + 1), 1000 * (retry || 0))));
    } catch (error) {
      if (attempt === 2) throw error;
      await wait(2000 * (attempt + 1));
    }
  }
}

async function harvest(provider, from, until, records, load = request) {
  let completed = 0, failed = 0;
  const crossref = provider === 'Crossref';
  for (const term of topics.flatMap(topic => topic.queries)) {
    try {
      for (let page = 1; page <= maxPages; page++) {
        const url = new URL(crossref ? 'https://api.crossref.org/works' : 'https://api.openalex.org/works');
        const params = crossref ? {
          'query.bibliographic': term, filter: 'type:journal-article,from-pub-date:' + from + ',until-pub-date:' + until,
          rows: pageSize, offset: (page - 1) * pageSize,
          select: 'DOI,title,type,container-title,publisher,ISSN,author,abstract,subject,published-online,published-print,published,issued'
        } : { search: term, filter: 'type:article|review,from_publication_date:' + from + ',to_publication_date:' + until,
          per_page: pageSize, page, select: 'id,doi,type,display_name,publication_date,primary_location,locations,authorships,topics,keywords,abstract_inverted_index' };
        for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
        if (!crossref && process.env.OPENALEX_API_KEY) url.searchParams.set('api_key', process.env.OPENALEX_API_KEY);
        if (crossref && process.env.CROSSREF_MAILTO) url.searchParams.set('mailto', process.env.CROSSREF_MAILTO);
        const data = await load(url);
        if (data.error) {
          if (/HTTP (401|403|429)/.test(data.error)) return { completed, partial: true };
          throw Error(String(data.error));
        }
        const items = crossref ? data.message?.items : data.results;
        if (!Array.isArray(items)) throw Error('Unexpected response');
        for (const work of items) {
          const paper = classify(crossref ? crossrefPaper(work) : openAlexPaper(work), from, until);
          if (paper) records.push(paper);
        }
        if (items.length < pageSize) break;
        await wait(300);
      }
      completed++;
    } catch {
      failed++;
      console.warn(provider + ' could not finish the query "' + term + '".');
    }
    if (failed >= 3 && !completed) break;
  }
  return { completed, partial: failed > 0 || !completed };
}

async function refresh(file, today = new Date()) {
  const until = today.toISOString().slice(0, 10);
  const since = days => new Date(today.getTime() - days * 86400000).toISOString().slice(0, 10);
  const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : selection;
  const incoming = [], partial = [];
  for (const provider of ['Crossref', 'OpenAlex']) {
    const result = await harvest(provider, since(14), until, incoming);
    if (result.partial) partial.push(provider);
    console.log(provider + ': ' + result.completed + ' completed searches');
  }
  if (!incoming.length) throw Error('No matching papers retrieved. The last published feed is retained.');
  const retained = previous.papers.filter(p => p.date >= since(60).slice(0, p.date.length) && p.date <= until);
  const papers = mergePapers([...incoming, ...retained]);
  const output = { updated: until, partial, papers };
  fs.writeFileSync(file + '.tmp', JSON.stringify(output));
  fs.renameSync(file + '.tmp', file);
  console.log(papers.length + ' papers from ' + new Set(papers.map(p => p.journal)).size + ' journals');
}
if (require.main === module) refresh(path.resolve(process.argv[2] || 'journal-feed.json')).catch(error => {
  console.error(error.message); process.exitCode = 1;
});
module.exports = { Atlas, feedSubjects, crossrefPaper, openAlexPaper, classify, mergePapers, harvest };
