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

import { join } from 'node:path';
import {
  ComponentSet,
  DeployResult,
  RegistryAccess,
  RequestStatus,
  VirtualTreeContainer,
} from '@salesforce/source-deploy-retrieve';
import { SourceTracking } from '@salesforce/source-tracking';
import { expect } from 'chai';
import sinon from 'sinon';
import { ConfigAggregator } from '@salesforce/core';
import { buildComponentSet, determineExitCode, resolveApi, validateTests } from '../../src/utils/deploy.js';
import { API, TestLevel } from '../../src/utils/types.js';
import { ConfigVars } from '../../src/configMeta.js';

describe('deploy utils', () => {
  describe('validateTests', () => {
    it('should return true if test-level is not RunSpecifiedTests', () => {
      expect(validateTests(TestLevel.NoTestRun, [])).to.be.true;
      expect(validateTests(TestLevel.RunLocalTests, [])).to.be.true;
      expect(validateTests(TestLevel.RunAllTestsInOrg, [])).to.be.true;
    });

    it('should return true if tests are specified and test-level is RunSpecifiedTests', () => {
      const actual = validateTests(TestLevel.RunSpecifiedTests, ['foo']);
      expect(actual).to.be.true;
    });

    it('should return false if tests are not specified and test-level is RunSpecifiedTests', () => {
      const actual = validateTests(TestLevel.RunSpecifiedTests, []);
      expect(actual).to.be.false;
    });
  });

  describe('resolveApi', () => {
    let sandbox: sinon.SinonSandbox;

    beforeEach(() => {
      sandbox = sinon.createSandbox();
    });

    afterEach(() => {
      sandbox.restore();
    });

    it('should return SOAP by default', async () => {
      sandbox.stub(ConfigAggregator.prototype, 'getInfo').returns({
        key: '',
        isLocal(): boolean {
          throw new Error('Function not implemented.');
        },
        isGlobal(): boolean {
          throw new Error('Function not implemented.');
        },
        isEnvVar(): boolean {
          throw new Error('Function not implemented.');
        },
      });
      const actual = await resolveApi();
      expect(actual).to.equal(API.SOAP);
    });

    it('should return SOAP if org-metadata-rest-deploy is set to false', async () => {
      sandbox.stub(ConfigAggregator.prototype, 'getInfo').returns({
        value: 'false',
        key: ConfigVars.ORG_METADATA_REST_DEPLOY,
        isLocal: () => true,
        isGlobal: () => false,
        isEnvVar: () => false,
      });
      const actual = await resolveApi();
      expect(actual).to.equal(API.SOAP);
    });

    it('should return REST if org-metadata-rest-deploy is set to true', async () => {
      sandbox.stub(ConfigAggregator.prototype, 'getInfo').returns({
        value: 'true',
        key: ConfigVars.ORG_METADATA_REST_DEPLOY,
        isLocal: () => true,
        isGlobal: () => false,
        isEnvVar: () => false,
      });
      const actual = await resolveApi();
      expect(actual).to.equal(API.REST);
    });
  });

  describe('determineExitCode', () => {
    it('should return 0 if status is Succeeded and is async deploy', () => {
      const deployResult = { response: { status: RequestStatus.Succeeded } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult, true);
      expect(actual).to.equal(0);
    });

    it('should return 1 if status is Failed and is async deploy', () => {
      const deployResult = { response: { status: RequestStatus.Failed } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult, true);
      expect(actual).to.equal(1);
    });

    it('should return 0 if status is Succeeded', () => {
      const deployResult = { response: { status: RequestStatus.Succeeded } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult);
      expect(actual).to.equal(0);
    });

    it('should return 1 if status is Canceled', () => {
      const deployResult = { response: { status: RequestStatus.Canceled } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult);
      expect(actual).to.equal(1);
    });

    it('should return 1 if status is Failed', () => {
      const deployResult = { response: { status: RequestStatus.Failed } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult);
      expect(actual).to.equal(1);
    });

    it('should return 68 if status is SucceededPartial', () => {
      const deployResult = { response: { status: RequestStatus.SucceededPartial } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult);
      expect(actual).to.equal(68);
    });

    it('should return 69 if status is InProgress', () => {
      const deployResult = { response: { status: RequestStatus.InProgress } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult);
      expect(actual).to.equal(69);
    });

    it('should return 69 if status is Pending', () => {
      const deployResult = { response: { status: RequestStatus.Pending } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult);
      expect(actual).to.equal(69);
    });

    it('should return 69 if status is Canceling', () => {
      const deployResult = { response: { status: RequestStatus.Canceling } } as unknown as DeployResult;
      const actual = determineExitCode(deployResult);
      expect(actual).to.equal(69);
    });
  });

  describe('buildComponentSet with no flags', () => {
    const registry = new RegistryAccess();
    const d360Dir = join('force-app', 'd360');
    const d360Files = (
      componentType: string,
      componentName: string,
      dataspaceName?: string,
      deploysWith: Array<{ componentType: string; name: string }> = []
    ): Array<{ name: string; data: Buffer }> => [
      { name: `${componentName}.json`, data: Buffer.from('{}') },
      {
        name: `${componentName}.meta.json`,
        data: Buffer.from(JSON.stringify({ componentType, componentName, dataspaceName, deploysWith })),
      },
    ];
    // A changed Data Lake Object that deploys with a Data Model Object in the default dataspace.
    const tree = new VirtualTreeContainer([
      { dirPath: 'force-app', children: ['d360'] },
      { dirPath: d360Dir, children: ['dataLakeObjects', 'dataspace'] },
      {
        dirPath: join(d360Dir, 'dataLakeObjects'),
        children: d360Files('DataLakeObject', 'myDlo__dll', undefined, [
          { componentType: 'DataModelObject', name: 'myDmo__dlm' },
        ]),
      },
      { dirPath: join(d360Dir, 'dataspace'), children: ['default'] },
      { dirPath: join(d360Dir, 'dataspace', 'default'), children: ['dataModelObjects'] },
      {
        dirPath: join(d360Dir, 'dataspace', 'default', 'dataModelObjects'),
        children: d360Files('DataModelObject', 'myDmo__dlm', 'default'),
      },
    ]);

    const fromLocalChanges = (fsPaths: string[]): Promise<ComponentSet> =>
      buildComponentSet({}, {
        registry,
        localChangesAsComponentSet: () => Promise.resolve([ComponentSet.fromSource({ fsPaths, tree, registry })]),
      } as unknown as SourceTracking);

    const members = (cs: ComponentSet): string[] =>
      cs
        .getSourceComponents()
        .toArray()
        .map((c) => `${c.type.name}:${c.fullName}`)
        .sort();

    it('adds the peers a changed D360 component deploys with', async () => {
      const cs = await fromLocalChanges([join(d360Dir, 'dataLakeObjects')]);

      expect(members(cs)).to.deep.equal(['DataLakeObject:myDlo__dll', 'DataModelObject:default.myDmo__dlm']);
    });

    it('keeps the peers out of the manifest', async () => {
      const cs = await fromLocalChanges([join(d360Dir, 'dataLakeObjects')]);

      const { types } = (await cs.getObject()).Package;
      expect(types.map((t) => `${t.name}:${t.members.join(',')}`)).to.deep.equal(['DataLakeObject:myDlo__dll']);
    });
  });
});
