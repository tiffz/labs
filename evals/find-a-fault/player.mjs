/** Sends one command to the app: node fresh-player.mjs <folder> <command> [numbers] */
import fs from 'node:fs';
import http from 'node:http';

const [folder, ...command] = process.argv.slice(2);
const { port } = JSON.parse(fs.readFileSync(`${folder}/session.json`, 'utf8'));
const request = http.request(
  { host: '127.0.0.1', port, method: 'POST' },
  (response) => {
    let text = '';
    response.on('data', (chunk) => (text += chunk));
    response.on('end', () => {
      process.stdout.write(text.replaceAll(' session/', ` ${folder}/`));
      if (response.statusCode !== 200) process.exitCode = 1;
    });
  }
);
request.on('error', (error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
request.end(JSON.stringify(command));
