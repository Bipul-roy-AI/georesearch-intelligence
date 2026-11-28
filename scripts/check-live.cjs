'use strict';
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function verify(base) {
  const expected = new Map(['index.html','journal-feed.json','catalog.html','catalog-data.js'].map(name => [name, hash(fs.readFileSync(name))]));
  const pending = new Set(expected.keys());
  for (let attempt=1; attempt<=30 && pending.size; attempt++) {
    for (const name of [...pending]) {
      const url = new URL(name === 'index.html' ? './' : name, base.replace(/\/?$/, '/'));
      url.searchParams.set('release', expected.get(name).slice(0,16) + '-' + attempt);
      try {
        const response = await fetch(url, { signal:AbortSignal.timeout(15000), cache:'no-store' });
        if (response.status !== 200 || hash(Buffer.from(await response.arrayBuffer())) !== expected.get(name)) continue;
        console.log('Verified public HTTP 200 and release content: ' + url.origin + url.pathname);
        pending.delete(name);
      } catch (error) { console.warn('Waiting for ' + name + ': ' + error.message); }
    }
    if (pending.size && attempt < 30) await wait(10000);
  }
  if (pending.size) throw Error('Public release could not be confirmed for ' + [...pending].join(', '));
  const { papers, partial, updated } = JSON.parse(fs.readFileSync('journal-feed.json','utf8'));
  const { Atlas } = require('./refresh-feed.cjs');
  console.log('Public feed: ' + papers.length + ' papers, ' + new Set(papers.map(x=>Atlas.norm(x.journal))).size +
    ' journals, ' + new Set(papers.map(x=>Atlas.norm(x.publisher)).filter(Boolean)).size + ' named publishers. Updated ' + updated + '. Partial sources: ' + (partial || []).join(', '));
}
verify(process.argv[2]).catch(error => { console.error(error.message); process.exitCode=1; });
