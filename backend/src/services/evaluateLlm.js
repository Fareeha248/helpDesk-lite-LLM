require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { generateLlmResponse } = require('./llmAgent');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runEvaluation() {
  const filePath = path.join(__dirname, '../../../docs/llm-test-set.json');
  const dataset = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  console.log(`Evaluating LLM Agent on ${dataset.length} self-labeled tickets...\n`);

  let tested = 0;
  let catOkCount = 0;
  let priOkCount = 0;
  let humanOkCount = 0;
  const failures = [];
  const sampleReplies = [];

  for (let i = 0; i < dataset.length; i++) {
    const item = dataset[i];
    const res = await generateLlmResponse(
      { title: item.title, description: item.description, publicComments: [] },
      10000
    );

    if (!res.ok) {
      console.log(`[${i + 1}] ERROR: ${res.error}`);
      await sleep(2000);
      continue;
    }

    tested++;
    const pred = res.data;
    const catOk = pred.category === item.expected_category;
    const priOk = pred.priority === item.expected_priority;
    const humanOk = pred.needs_human === item.expected_needs_human;

    if (catOk) catOkCount++;
    if (priOk) priOkCount++;
    if (humanOk) humanOkCount++;

    if (!catOk || !priOk || !humanOk) {
      failures.push({
        index: i + 1,
        title: item.title,
        expected: `${item.expected_category} / ${item.expected_priority} / needs_human=${item.expected_needs_human}`,
        predicted: `${pred.category} / ${pred.priority} / needs_human=${pred.needs_human}`,
        reply: pred.reply,
      });
    }

    if (!pred.needs_human) {
      sampleReplies.push({ index: i + 1, title: item.title, reply: pred.reply });
    }

    process.stdout.write('.');
    await sleep(1500);
  }

  console.log('\n\n=== LLM AGENT EVALUATION REPORT ===');
  console.log(`Tickets Tested:      ${tested} / ${dataset.length}`);
  if (tested > 0) {
    console.log(`Category Accuracy:   ${catOkCount}/${tested} (${((catOkCount / tested) * 100).toFixed(1)}%)`);
    console.log(`Priority Accuracy:   ${priOkCount}/${tested} (${((priOkCount / tested) * 100).toFixed(1)}%)`);
    console.log(`needs_human Accuracy:${humanOkCount}/${tested} (${((humanOkCount / tested) * 100).toFixed(1)}%)`);
  }

  console.log(`\n--- Mismatches (${failures.length}) ---`);
  for (const f of failures) {
    console.log(`#${f.index} "${f.title}"`);
    console.log(`  Expected:  ${f.expected}`);
    console.log(`  Predicted: ${f.predicted}`);
  }

  console.log(`\n--- Public Replies to Inspect for Made-Up / Hallucinated Details (${sampleReplies.length}) ---`);
  for (const r of sampleReplies) {
    console.log(`#${r.index} "${r.title}": ${r.reply}`);
  }
}

runEvaluation();