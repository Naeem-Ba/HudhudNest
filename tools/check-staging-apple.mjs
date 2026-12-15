// Stops a Staging build whose Apple Sign-In settings could reach Production. Run by `npm run build:staging`
// before `ng build`; reads the same environment variables as tools/generate-env.mjs and prints no values.
import { pathToFileURL } from 'node:url';

import { checkStagingApple } from './lib/apple-staging.mjs';

export function main(env = process.env, log = console) {
  const problems = checkStagingApple(env);
  for (const problem of problems) log.error(`[staging-apple] ${problem}`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
