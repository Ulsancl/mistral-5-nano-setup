'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../Mistral-5-Nano-Fast/client/app.js'), 'utf8');
const begin = source.indexOf('function repetitionWatch(');
const end = source.indexOf('\nasync function generate(', begin);
assert(begin !== -1 && end > begin);
const check = vm.runInNewContext('(' + source.slice(begin, end) + ')', {}, {timeout:1000});
function run(text, answering = false){
  const job = {answering};
  for(let i=0;i<text.length;i+=16) check(job,text.slice(i,i+16));
  return !!job.repeating;
}
assert.equal(run('다시 확인하겠습니다. '.repeat(100)),true);
assert.equal(run('This is the repeated thought. '.repeat(60)),true);
assert.equal(run('다시 확인하겠습니다. '.repeat(100),true),false);
assert.equal(run('{"key":"a"}'.repeat(200)),false);
assert.equal(run('|열|필드|\n'.repeat(200)),false);
assert.equal(run('value\tvalue\n'.repeat(200)),false);
assert.equal(run('function next(){return 0;}\n'.repeat(100)),false);
assert.equal(run('short'.repeat(15)),false);
assert.equal(run('A'.repeat(9000)),true);
console.log('추론 반복 경고와 대조군 9건 통과');
