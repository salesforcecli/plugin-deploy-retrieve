/*
 * Copyright 2026, Salesforce, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from 'chai';

// These libraries are shared with the other sf plugins bundled in @salesforce/cli.
// An exact pin (no ^) prevents yarn from deduping them in the CLI, which creates a nested copy under
// node_modules/@salesforce/plugin-deploy-retrieve/node_modules and can exceed Windows path-length limits.
const MUST_USE_CARET = ['@salesforce/source-deploy-retrieve', '@salesforce/source-tracking', '@salesforce/core'];

describe('package.json dependency ranges', () => {
  const pkg = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as {
    dependencies: Record<string, string>;
  };

  MUST_USE_CARET.forEach((name) => {
    it(`${name} uses a caret range so it can be deduped by consumers`, () => {
      expect(pkg.dependencies[name], `${name} must be in dependencies`).to.be.a('string');
      expect(pkg.dependencies[name], `${name} must use a caret (^) range, not an exact pin`).to.match(/^\^\d/);
    });
  });
});
