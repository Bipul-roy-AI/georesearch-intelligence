'use strict';
const assert = require('node:assert/strict');
const { crossrefPaper, openAlexPaper, classify, mergePapers, harvest } = require('./refresh-feed.cjs');

const from = '2026-01-01', until = '2026-01-31';
const work = {
  DOI: '10.1234/example', title: ['Ecohydrological modelling of vegetation water interactions'],
  type: 'journal-article', 'container-title': ['Interdisciplinary Journal'],
  'published-online': { 'date-parts': [[2026, 1, 12]] }, 'published-print': { 'date-parts': [[2026, 3]] }
};
const a = classify(crossrefPaper(work), from, until);
assert.ok(a.subjects.includes('ecohydrology'));
assert.equal(a.date, '2026-01-12');
assert.equal(classify(crossrefPaper(work), from, '2026-01-10'), null);
assert.equal(crossrefPaper({ ...work, type:'posted-content' }), null);
assert.equal(classify(crossrefPaper({ ...work, title: ['Dental cement'] }), from, until), null);
const b = classify(openAlexPaper({ type:'article', display_name:'GIS applied to flood inundation modelling',
  id:'https://openalex.org/W1', doi:'https://doi.org/10.1234/example', publication_date:'2026-01-12',
  primary_location: { source: { type:'journal', display_name:'Interdisciplinary Journal' } }
}), from, until);
assert.ok(b.subjects.includes('gis') && b.subjects.includes('hydraulic-model'));
const merged = mergePapers([a,b]);
assert.equal(merged.length, 1);
assert.ok(merged[0].subjects.includes('ecohydrology') && merged[0].subjects.includes('gis'));
assert.ok(!Object.hasOwn(merged[0], 'evidence'));
assert.equal(openAlexPaper({ type:'article', primary_location:{ source:{ type:'repository' } } }), null);
assert.equal(crossrefPaper({ ...work, 'published-online':undefined }).date,'2026-03');
(async () => {
  const papers = [];
  const result = await harvest('Crossref', from, until, papers, async url => {
    assert.ok(url.searchParams.get('filter').includes('type:journal-article'));
    assert.ok(!url.searchParams.get('filter').includes('issn'));
    return {message:{items:[work]}};
  });
  assert.ok(result.completed >= 6 && !result.partial);
  assert.equal(mergePapers(papers).length, 1);
  assert.ok((await harvest('OpenAlex', from, until, [], async () => ({error:'HTTP 403'}))).partial);
  console.log('Passed journal feed collection, subject filtering, date, deduplication and partial-source checks.');
})().catch(error => { console.error(error); process.exitCode = 1; });
