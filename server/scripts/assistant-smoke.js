import { assistantConfig } from '../src/config/assistant.js';
import { embedText, generateText } from '../src/services/assistant/ollamaClient.js';

// Deliberately synthetic: never load mailbox or user chat data in this script.
try {
  console.log(`Embedding test using ${assistantConfig.embeddingModel}...`);
  const vector = await embedText('This is a local model test.');
  console.log(`OK: embedding has ${vector.length} dimensions.`);
  console.log(`Generation test using ${assistantConfig.generationModel}...`);
  let output = '';
  for await (const piece of generateText('In one short sentence, say hello.')) output += piece;
  if (!output.trim()) throw new Error('Local generation returned empty text.');
  console.log(`OK: generated a nonempty response (${output.length} characters).`);
} catch (error) {
  console.error(`Local model test failed: ${error.message}`);
  process.exitCode = 1;
}
