'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Atlas, feedSubjects } = require('./refresh-feed.cjs');

function parseCatalogue(csv) {
  const [headers, ...rows] = Atlas.csvRows(csv, ',');
  const columns = new Map(headers.map((name, i) => [name.trim().toLowerCase(), i]));
  for (const name of ['journal title', 'publisher', 'subjects', 'keywords', 'journal issn (print version)', 'journal eissn (online version)']) {
    if (!columns.has(name)) throw Error('Missing DOAJ column: ' + name);
  }
  const journals = [];
  for (const row of rows) {
    const get = key => row[columns.get(key)] || '';
    const title = get('journal title');
    if (!title) continue;
    const issns = Atlas.issns([get('journal issn (print version)'), get('journal eissn (online version)')]);
    const record = Atlas.url(get('url in doaj')) || (issns.length ? 'https://doaj.org/toc/' + issns[0] : '');
    const url = Atlas.url(get('journal url')) || record;
    const subjects = feedSubjects(title, [get('alternative title'), get('subjects'), get('keywords')]);
    journals.push({title, publisher: get('publisher'), url, record, issns, subjects});
  }
  if (!journals.length) throw Error('Empty DOAJ catalogue');
  return journals;
}

async function run() {
  const target = path.resolve('catalog-data.js');
  try {
    let response;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        response = await fetch('https://doaj.org/csv', {signal: AbortSignal.timeout(90000), headers:{'User-Agent':'FieldAtlas/2 (https://github.com/Bipul-roy-AI/georesearch-intelligence)'}});
        if (!response.ok) throw Error('DOAJ HTTP ' + response.status);
        const journals = parseCatalogue(await response.text());
        const catalogue = { retrieved: new Date().toISOString().slice(0,10), journals };
        fs.writeFileSync(target + '.tmp', 'window.FieldAtlasCatalogue=' + JSON.stringify(catalogue).replace(/</g,'\\u003c') + ';\n');
        fs.renameSync(target + '.tmp', target);
        const relevant = journals.filter(j => j.subjects.length).length;
        const publishers = new Set(journals.map(j => Atlas.norm(j.publisher)).filter(Boolean)).size;
        console.log('DOAJ catalogue: ' + journals.length + ' journals, ' + publishers + ' named publishers, ' + relevant + ' journals tagged to Field Atlas subjects.');
        return;
      } catch (error) {
        if (attempt === 3) throw error;
        await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
      }
    }
  } catch (error) {
    if (!fs.existsSync(target)) throw error;
    console.warn('DOAJ unavailable. Keeping the previous catalogue: ' + error.message);
  }
}
if (require.main === module) run().catch(error => { console.error(error.message); process.exitCode=1; });
module.exports = {parseCatalogue};
