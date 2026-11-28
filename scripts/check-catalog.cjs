'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parseCatalogue } = require('./refresh-catalog.cjs');
const example = 'Journal title,Publisher,Subjects,Keywords,Journal ISSN (print version),Journal EISSN (online version),Journal URL\n"Hydrology, Water","Example, Press",Hydrology,groundwater,1234-5678,,https://example.org/journal\nArts,Test Press,Art,,,,https://example.net/arts';
const fixture = parseCatalogue(example);
assert.equal(fixture.length,2);
assert.equal(fixture[0].title,'Hydrology, Water');
assert.ok(fixture[0].subjects.includes('hydrology'));
assert.deepEqual(Array.from(fixture[1].subjects),[]);
assert.throws(()=>parseCatalogue('title\nUnknown'),/Missing DOAJ column/);
const data = {retrieved:'2026-01-01',journals:fixture};
if (fs.existsSync('catalog-data.js')) {
  const body = fs.readFileSync('catalog-data.js','utf8');
  const exported = JSON.parse(body.slice('window.FieldAtlasCatalogue='.length).trimEnd().replace(/;$/,''));
  assert.ok(exported.journals.length > 0);
  assert.ok(exported.journals.every(j => j.title && Array.isArray(j.issns) && Array.isArray(j.subjects)));
  assert.ok(exported.journals.some(j => j.subjects.includes('hydrology')));
  console.log('Validated downloaded DOAJ catalogue with ' + exported.journals.length + ' records.');
}
class Element {
  constructor() {this.children=[];this.value='';this.textContent='';}
  append(...items){this.children.push(...items);}
  add(item){this.children.push(item);}
  setAttribute(key,value){this[key]=value;}
  replaceChildren(){this.children=[];}
}
const elements = new Map(), get=id=>{if (!elements.has(id)) elements.set(id,new Element());return elements.get(id);};
const doc = {getElementById:get, createElement:()=>new Element(), createTextNode:text=>text};
const html = fs.readFileSync('catalog.html','utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
vm.runInNewContext(script,{document:doc,window:{FieldAtlasCatalogue:data},location:{hash:'#publishers'},Option:class {constructor(t,v){this.value=v;}}});
assert.equal(get('list').children.length,2);
get('query').value='12345678';get('query').oninput();
get('list').children[0].children[0].children[0].onclick();
assert.equal(get('list').children[0].children[0].children[0].href,'https://example.org/journal');
assert.equal(get('scope').hidden,false);
get('clear').onclick();get('subject').value='hydrology';get('subject').onchange();
assert.match(get('count').textContent,/1 journal · 1 named publisher/);
console.log('Passed catalogue import, ISSN search, subject filtering and publisher navigation.');
