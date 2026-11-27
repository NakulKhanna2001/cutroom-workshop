import { readFile } from 'node:fs/promises';
import { exampleJob } from './src/model.js';
import { solve } from './src/solver.js';
import { verifyPlan } from './src/verify.js';

const help = [
  'node cli.js example                       Print the example order as JSON',
  'node cli.js plan [order.json]             Generate and verify a cutting plan',
  'node cli.js verify order.json plan.json   Replay a plan and report geometry',
  'node cli.js compare order.json plan.json  Compare a supplied layout with the planner'
].join('\n');

async function readJson(path) {
  const source = await readFile(path, 'utf8');
  try { return JSON.parse(source.replace(/^\uFEFF/, '')); }
  catch { throw new Error(`Invalid JSON in ${path}.`); }
}

async function main(args) {
  const [command, ...files] = args;
  if (!command || command === '--help') {
    console.log(help);
    return;
  }
  let output;
  if (command === 'example' && files.length === 0) {
    output = exampleJob();
  } else if (command === 'plan' && files.length <= 1) {
    const job = files.length ? await readJson(files[0]) : exampleJob();
    output = solve(job);
    verifyPlan(job, output);
  } else if ((command === 'verify' || command === 'compare') && files.length === 2) {
    const [job, submitted] = await Promise.all(files.map(readJson));
    const replay = verifyPlan(job, submitted);
    if (command === 'verify') {
      output = replay;
    } else {
      const generated = solve(job);
      const checked = verifyPlan(job, generated);
      output = {
        supplied: { sheets: replay.sheets.length, cuts: replay.totals.cutCount },
        planner: { sheets: checked.sheets.length, cuts: checked.totals.cutCount, method: generated.method },
        sheetDifference: replay.sheets.length - checked.sheets.length
      };
    }
  } else {
    throw new Error(help);
  }
  console.log(JSON.stringify(output, null, 2));
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
