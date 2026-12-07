import { spawn } from 'node:child_process';
import { assistantConfig } from '../src/config/assistant.js';

const action = process.argv[2];
if (!['serve', 'pull'].includes(action)) {
  console.error('Usage: node scripts/assistant-models.js serve|pull');
  process.exit(1);
}
const env = { ...process.env, OLLAMA_HOST: `127.0.0.1:${assistantConfig.ollamaPort}`, OLLAMA_NO_CLOUD: '1' };
const run = (args) => new Promise((resolve, reject) => {
  const child = spawn('ollama', args, { stdio: 'inherit', env });
  child.on('error', reject);
  child.on('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`ollama exited (${signal || code})`)));
});
try {
  if (action === 'serve') await run(['serve']);
  else {
    await run(['pull', assistantConfig.generationModel]);
    if (assistantConfig.embeddingModel !== assistantConfig.generationModel) await run(['pull', assistantConfig.embeddingModel]);
  }
} catch (error) {
  console.error(error.code === 'ENOENT' ? 'Ollama is not installed or not on PATH.' : error.message);
  process.exitCode = 1;
}
