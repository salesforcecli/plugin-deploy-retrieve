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
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { assert, expect, config } from 'chai';
import sinon from 'sinon';
import {
  DeployMessage,
  DeployResult,
  Failures,
  FileResponse,
  ComponentStatus,
} from '@salesforce/source-deploy-retrieve';
import { Ux } from '@salesforce/sf-plugins-core';
import { getCoverageFormattersOptions } from '../../src/utils/coverage.js';
import { getZipFileSize, readableTime } from '../../src/utils/output.js';
import { DeployResultFormatter } from '../../src/formatters/deployResultFormatter.js';
import { TestLevel } from '../../src/utils/types.js';
import { getDeployResult } from './deployResponses.js';

config.truncateThreshold = 0;

describe('deployResultFormatter', () => {
  const sandbox = sinon.createSandbox();

  afterEach(() => {
    sandbox.restore();
  });

  describe('displayFailures', () => {
    const deployResultFailure = getDeployResult('failed');
    let tableStub: sinon.SinonStub;
    let uxLogStub: sinon.SinonStub;

    beforeEach(() => {
      tableStub = sandbox.stub(Ux.prototype, 'table');
      uxLogStub = sandbox.stub(Ux.prototype, 'log');
    });

    it('prints file responses, and messages from server', () => {
      const formatter = new DeployResultFormatter(deployResultFailure, { verbose: true });
      formatter.display();
      expect(tableStub.callCount).to.equal(1);
      expect(tableStub.firstCall.args[0]).to.deep.equal({
        data: [
          {
            type: 'ApexClass',
            fullName: 'ProductController',
            error: 'This component has some problems',
            loc: '27:18',
          },
        ],
        columns: [
          { key: 'type', name: 'Type' },
          { key: 'fullName', name: 'Name' },
          { key: 'error', name: 'Problem' },
          { key: 'loc', name: 'Line:Column' },
        ],
        title: '\x1B[1m\x1B[31mComponent Failures [1]\x1B[39m\x1B[22m',
        overflow: 'wrap',
      });
    });

    it('displays errors from the server not in file responses', () => {
      const deployFailure = getDeployResult('failed');
      const error1 = {
        changed: false,
        componentType: 'ApexClass',
        created: false,
        createdDate: '2021-04-27T22:18:07.000Z',
        deleted: false,
        fileName: 'classes/ProductController.cls',
        fullName: 'ProductController',
        success: false,
        problemType: 'Error',
        problem: 'This component has some problems',
        lineNumber: '27',
        columnNumber: '18',
      } as DeployMessage;

      // add package.xml error, which is different from a FileResponse error
      const error2 = {
        changed: false,
        componentType: '',
        created: false,
        createdDate: '2023-11-17T21:18:36.000Z',
        deleted: false,
        fileName: 'package.xml',
        fullName: 'Create_property',
        problem:
          "An object 'Create_property' of type Flow was named in package.xml, but was not found in zipped directory",
        problemType: 'Error',
        success: false,
      } as DeployMessage;

      const testFailure1 = {
        id: '01pDS00001AQcuGYAT',
        message: 'System.AssertException: Assertion Failed: Expected: 0, Actual: 1',
        methodName: 'successResponse',
        name: 'GeocodingServiceTest',
        namespace: null,
        packageName: 'GeocodingServiceTest',
        stackTrace: 'Class.GeocodingServiceTest.successResponse: line 32, column 1',
        time: '70',
        type: 'Class',
      } as Failures;

      deployFailure.response.details.componentFailures = [error1, error2];
      deployFailure.response.numberTestErrors = 1;
      deployFailure.response.runTestsEnabled = true;
      deployFailure.response.details.runTestResult = {
        numTestsRun: '1',
        numFailures: '1',
        totalTime: '3511',
        failures: [testFailure1],
      };
      sandbox.stub(deployFailure, 'getFileResponses').returns([
        {
          fullName: error1.fullName,
          filePath: error1.fileName,
          type: error1.componentType,
          state: 'Failed',
          lineNumber: error1.lineNumber,
          columnNumber: error1.columnNumber,
          error: error1.problem,
          problemType: error1.problemType,
        },
      ] as FileResponse[]);
      const formatter = new DeployResultFormatter(deployFailure, {
        verbose: true,
        'test-level': TestLevel.RunAllTestsInOrg,
      });
      formatter.display();
      expect(tableStub.callCount).to.equal(1);
      expect(tableStub.firstCall.args[0]).to.deep.equal({
        data: [
          {
            type: '',
            fullName: 'Create_property',
            error:
              "An object 'Create_property' of type Flow was named in package.xml, but was not found in zipped directory",
            loc: '',
          },
          {
            type: 'ApexClass',
            fullName: 'ProductController',
            error: 'This component has some problems',
            loc: '27:18',
          },
        ],
        columns: [
          { key: 'type', name: 'Type' },
          { key: 'fullName', name: 'Name' },
          { key: 'error', name: 'Problem' },
          { key: 'loc', name: 'Line:Column' },
        ],
        title: '\x1B[1m\x1B[31mComponent Failures [2]\x1B[39m\x1B[22m',
        overflow: 'wrap',
      });
      // @ts-expect-error we expect args to be strings
      const uxLogArgs: Array<[string]> = uxLogStub.args;
      expect(stripVTControlCharacters(uxLogArgs[2][0])).to.equal('Test Failures [1]');
      expect(stripVTControlCharacters(uxLogArgs[3][0])).to.equal(`• ${testFailure1.name}.${testFailure1.methodName}`);
      expect(stripVTControlCharacters(uxLogArgs[4][0])).to.equal(`  message: ${testFailure1.message}`);
    });
  });

  describe('displayDeletes', () => {
    let tableStub: sinon.SinonStub;

    beforeEach(() => {
      tableStub = sandbox.stub(Ux.prototype, 'table');
    });

    it('should display pre-destructive delete files in Deleted Source table', () => {
      const deployResult = getDeployResult('successSync');

      // Create pre-destructive file responses with proper typing
      const preDestructiveFiles: FileResponse[] = [
        {
          fullName: 'CustomObject__c',
          type: 'CustomObject',
          state: ComponentStatus.Deleted,
          filePath: 'force-app/main/default/objects/CustomObject__c/CustomObject__c.object-meta.xml',
        },
        {
          fullName: 'CustomField__c.TestField__c',
          type: 'CustomField',
          state: ComponentStatus.Deleted,
          filePath: 'force-app/main/default/objects/CustomObject__c/fields/TestField__c.field-meta.xml',
        },
      ];

      // Pass pre-destructive files as extraDeletes to formatter
      // eslint-disable-next-line @typescript-eslint/no-explicit-any,@typescript-eslint/no-unsafe-argument
      const formatter = new DeployResultFormatter(deployResult, { verbose: true }, preDestructiveFiles as any);
      formatter.display();

      // The formatter should call table() to display the Deleted Source
      const deletesTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Deleted Source');
      });

      expect(deletesTableCall).to.exist;
      if (deletesTableCall) {
        const tableArg = deletesTableCall.args[0] as {
          data: Array<{ fullName: string; type: string; filePath: string; state: string }>;
        };
        expect(tableArg.data).to.deep.equal([
          {
            fullName: 'CustomObject__c',
            type: 'CustomObject',
            state: 'Deleted',
            filePath: 'force-app/main/default/objects/CustomObject__c/CustomObject__c.object-meta.xml',
          },
          {
            fullName: 'CustomField__c.TestField__c',
            type: 'CustomField',
            state: 'Deleted',
            filePath: 'force-app/main/default/objects/CustomObject__c/fields/TestField__c.field-meta.xml',
          },
        ]);
      }
    });

    it('should not display Deleted Source table when there are no deletes', () => {
      const deployResult = getDeployResult('successSync');

      // Pass empty pre-destructive files
      const formatter = new DeployResultFormatter(deployResult, { verbose: true }, []);
      formatter.display();

      // Verify no Deleted Source table is displayed
      const deletesTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Deleted Source');
      });

      expect(deletesTableCall).to.not.exist;
    });
  });

  describe('displayNotifications', () => {
    let tableStub: sinon.SinonStub;

    beforeEach(() => {
      tableStub = sandbox.stub(Ux.prototype, 'table');
    });

    it('displays notifications table when notifications array is present', () => {
      const deployResult = getDeployResult('successSync', {
        notifications: [
          {
            messageCode: 'ApexApiVersionRetirement',
            messageText: 'This deployment contains 2 Apex classes with warnings.',
          },
          {
            messageCode: 'ApexApiVersionRetirement',
            messageText: 'This deployment contains 1 Apex triggers with warnings.',
          },
        ],
      });
      const formatter = new DeployResultFormatter(deployResult, { verbose: true });
      formatter.display();

      const notificationsTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Notifications');
      });

      expect(notificationsTableCall).to.exist;
      if (notificationsTableCall) {
        const tableArg = notificationsTableCall.args[0] as {
          data: Array<{ messageCode: string; messageText: string }>;
        };
        expect(tableArg.data).to.have.lengthOf(2);
        expect(tableArg.data[0].messageCode).to.equal('ApexApiVersionRetirement');
      }
    });

    it('displays notifications table when a single notification object is present', () => {
      const deployResult = getDeployResult('successSync', {
        notifications: {
          messageCode: 'ApexApiVersionRetirement',
          messageText: 'This deployment contains 1 Apex triggers with warnings.',
        },
      });
      const formatter = new DeployResultFormatter(deployResult, { verbose: true });
      formatter.display();

      const notificationsTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Notifications');
      });

      expect(notificationsTableCall).to.exist;
      if (notificationsTableCall) {
        const tableArg = notificationsTableCall.args[0] as {
          data: Array<{ messageCode: string; messageText: string }>;
        };
        expect(tableArg.data).to.have.lengthOf(1);
        expect(tableArg.data[0].messageCode).to.equal('ApexApiVersionRetirement');
      }
    });

    it('does not display notifications table when notifications are absent', () => {
      const deployResult = getDeployResult('successSync');
      const formatter = new DeployResultFormatter(deployResult, { verbose: true });
      formatter.display();

      const notificationsTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Notifications');
      });

      expect(notificationsTableCall).to.not.exist;
    });

    it('includes notifications in JSON output', async () => {
      const notifications = [
        {
          messageCode: 'ApexApiVersionRetirement',
          messageText: 'This deployment contains 2 Apex classes with warnings.',
        },
      ];
      const deployResult = getDeployResult('successSync', { notifications });
      const formatter = new DeployResultFormatter(deployResult, {});
      const json = await formatter.getJson();
      expect(json).to.have.property('notifications').deep.equal(notifications);
    });
  });

  describe('displayTransportOperations', () => {
    let tableStub: sinon.SinonStub;

    beforeEach(() => {
      tableStub = sandbox.stub(Ux.prototype, 'table');
    });

    it('displays one row per transport operation', () => {
      const deployResult = Object.assign(getDeployResult('successSync'), {
        getTransportOperationResults: () => [
          { transportLabel: 'Elastic Compute', operation: 'Upload App1', status: 'Succeeded' },
          { transportLabel: 'Elastic Compute', operation: 'Upload App2', status: 'Succeeded' },
        ],
      });

      new DeployResultFormatter(deployResult, {}).display();

      const operationsTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Pre- and Post-Deploy Operations');
      });
      expect(operationsTableCall).to.exist;
      expect(operationsTableCall?.args[0]).to.deep.include({
        data: [
          { transportLabel: 'Elastic Compute', operation: 'Upload App1', status: 'Succeeded' },
          { transportLabel: 'Elastic Compute', operation: 'Upload App2', status: 'Succeeded' },
        ],
        columns: [
          { key: 'transportLabel', name: 'Provider' },
          { key: 'operation', name: 'Operation' },
          { key: 'status', name: 'Status' },
        ],
      });
    });

    it('does not display a table when no transport operations are available', () => {
      new DeployResultFormatter(getDeployResult('successSync'), {}).display();

      const operationsTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Pre- and Post-Deploy Operations');
      });
      expect(operationsTableCall).to.not.exist;
    });

    it('includes transport operations in the JSON output', async () => {
      const operations = [{ transportLabel: 'Elastic Compute', operation: 'Upload App1', status: 'Succeeded' }];
      const deployResult = Object.assign(getDeployResult('successSync'), {
        getTransportOperationResults: () => operations,
      });

      expect(await new DeployResultFormatter(deployResult, {}).getJson())
        .to.have.property('transportOperations')
        .deep.equal(operations);
      expect(await new DeployResultFormatter(deployResult, { concise: true }).getJson())
        .to.have.property('transportOperations')
        .deep.equal(operations);
    });

    it('omits transportOperations from the JSON output when there are none', async () => {
      const json = await new DeployResultFormatter(getDeployResult('successSync'), {}).getJson();
      expect(json).to.not.have.property('transportOperations');
    });
  });

  describe('displayComputeOperations', () => {
    let tableStub: sinon.SinonStub;

    beforeEach(() => {
      tableStub = sandbox.stub(Ux.prototype, 'table');
    });

    it('shows monitor commands for successfully deployed Compute apps', () => {
      const deployResult = Object.assign(getDeployResult('successSync'), {
        getFileResponses: () => [
          {
            type: 'ComputeApp',
            fullName: 'orders-api',
            state: ComponentStatus.Created,
            filePath: 'force-app/main/default/computeApps/orders-api/orders-api.computeApp-meta.xml',
          },
          {
            type: 'ComputeApp',
            fullName: 'billing',
            state: ComponentStatus.Changed,
            filePath: 'force-app/main/default/computeApps/billing/billing.computeApp-meta.xml',
          },
        ],
      });

      new DeployResultFormatter(deployResult, {}).display();

      const computeTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Compute provisioning and build queued [2]');
      });
      expect(computeTableCall?.args[0]).to.deep.include({
        data: [
          { app: 'billing', nextStep: 'sf compute display --name billing' },
          { app: 'orders-api', nextStep: 'sf compute display --name orders-api' },
        ],
        columns: [
          { key: 'app', name: 'App' },
          { key: 'nextStep', name: 'Next step' },
        ],
      });
    });

    it('does not show a monitor command for deleted or unchanged Compute apps', () => {
      const deployResult = Object.assign(getDeployResult('successSync'), {
        getFileResponses: () => [
          {
            type: 'ComputeApp',
            fullName: 'orders-api',
            state: ComponentStatus.Deleted,
            filePath: 'force-app/main/default/computeApps/orders-api/orders-api.computeApp-meta.xml',
          },
          {
            type: 'ComputeApp',
            fullName: 'billing',
            state: ComponentStatus.Unchanged,
            filePath: 'force-app/main/default/computeApps/billing/billing.computeApp-meta.xml',
          },
        ],
      });

      new DeployResultFormatter(deployResult, {}).display();

      const titles = tableStub.getCalls().map((call) => (call.args[0] as { title?: string }).title ?? '');
      expect(titles.some((title) => title.includes('Compute provisioning and build queued'))).to.be.false;
    });

    it('does not show a monitor command for validations', () => {
      const deployResult = Object.assign(getDeployResult('successSync', { checkOnly: true }), {
        getFileResponses: () => [
          {
            type: 'ComputeApp',
            fullName: 'orders-api',
            state: ComponentStatus.Created,
            filePath: 'force-app/main/default/computeApps/orders-api/orders-api.computeApp-meta.xml',
          },
        ],
      });

      new DeployResultFormatter(deployResult, {}).display();

      const computeTableCall = tableStub.getCalls().find((call) => {
        const callArg = call.args[0] as { title?: string };
        return callArg?.title?.includes('Compute provisioning and build queued');
      });
      expect(computeTableCall).to.not.exist;
    });

    it('shows no Compute or transport operations output when no ComputeApp is deployed', () => {
      const deployResult = Object.assign(getDeployResult('successSync'), {
        getFileResponses: () => [
          {
            type: 'ApexClass',
            fullName: 'ProductController',
            state: ComponentStatus.Created,
            filePath: 'force-app/main/default/classes/ProductController.cls',
          },
        ],
      });

      new DeployResultFormatter(deployResult, {}).display();

      const titles = tableStub.getCalls().map((call) => (call.args[0] as { title?: string }).title ?? '');
      expect(titles.some((title) => title.includes('Compute provisioning and build queued'))).to.be.false;
      expect(titles.some((title) => title.includes('Pre- and Post-Deploy Operations'))).to.be.false;
    });

    it('shows Validate in Pre- and Post-Deploy Operations but no provisioning table for a validated ComputeApp', () => {
      const deployResult = Object.assign(getDeployResult('successSync', { checkOnly: true }), {
        getFileResponses: () => [
          {
            type: 'ComputeApp',
            fullName: 'MyApp',
            state: ComponentStatus.Changed,
            filePath: 'force-app/main/default/computeApps/MyApp/MyApp.computeApp-meta.xml',
          },
        ],
        getTransportOperationResults: () => [
          { transportLabel: 'Elastic Compute', operation: 'Validate MyApp', status: 'Succeeded' },
        ],
      });

      new DeployResultFormatter(deployResult, {}).display();

      const preDeploy = tableStub
        .getCalls()
        .find((call) => (call.args[0] as { title?: string }).title?.includes('Pre- and Post-Deploy Operations'));
      expect((preDeploy?.args[0] as { data: Array<{ operation: string }> }).data[0].operation).to.equal(
        'Validate MyApp'
      );
      const titles = tableStub.getCalls().map((call) => (call.args[0] as { title?: string }).title ?? '');
      expect(titles.some((title) => title.includes('Compute provisioning and build queued'))).to.be.false;
    });

    it('prints a transport note once under the transport operations table', () => {
      const note = 'Packaged and checked only. The org validates against the last uploaded source.';
      const logStub = sandbox.stub(Ux.prototype, 'log');
      const deployResult = Object.assign(getDeployResult('successSync', { checkOnly: true }), {
        getTransportOperationResults: () => [
          { transportLabel: 'Elastic Compute', operation: 'Validate App1', status: 'Succeeded', message: note },
          { transportLabel: 'Elastic Compute', operation: 'Validate App2', status: 'Succeeded', message: note },
        ],
      });

      new DeployResultFormatter(deployResult, {}).display();

      expect(logStub.getCalls().filter((call) => call.args[0] === note)).to.have.lengthOf(1);
    });
  });

  describe('coverage functions', () => {
    describe('getCoverageFormattersOptions', () => {
      it('clover, json', () => {
        const result = getCoverageFormattersOptions(['clover', 'json']);
        expect(result).to.deep.equal({
          reportFormats: ['clover', 'json'],
          reportOptions: {
            clover: { file: path.join('coverage', 'clover.xml'), projectRoot: '.' },
            json: { file: path.join('coverage', 'coverage.json') },
          },
        });
      });

      it('will warn when code coverage warning present from server', () => {
        const deployResult = getDeployResult('codeCoverageWarning');
        const formatter = new DeployResultFormatter(deployResult, {});
        const warnStub = sandbox.stub(Ux.prototype, 'warn');
        formatter.display();
        expect(warnStub.callCount).to.equal(1);
        expect(warnStub.firstCall.args[0]).to.equal(
          'Average test coverage across all Apex Classes and Triggers is 25%, at least 75% test coverage is required.'
        );
      });

      it('will write test output when in json mode', async () => {
        const deployResult = getDeployResult('passedTest');
        const formatter = new DeployResultFormatter(deployResult, {
          junit: true,
          'coverage-formatters': ['text', 'cobertura'],
        });
        // private method stub
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const coverageReportStub = sandbox.stub(formatter, 'createCoverageReport');
        // private method stub
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const junitStub = sandbox.stub(formatter, 'createJunitResults');
        await formatter.getJson();
        expect(coverageReportStub.calledOnce).to.equal(true);
        expect(junitStub.calledOnce).to.equal(true);
      });

      it('teamcity', () => {
        const result = getCoverageFormattersOptions(['teamcity']);
        expect(result).to.deep.equal({
          reportFormats: ['teamcity'],
          reportOptions: {
            teamcity: { file: path.join('coverage', 'teamcity.txt'), blockName: 'coverage' },
          },
        });
      });
    });
  });

  describe('replacements', () => {
    const deployResultSuccess = getDeployResult('successSync');
    const deployResultSuccessWithReplacements = {
      ...getDeployResult('successSync'),
      replacements: new Map<string, string[]>([['foo', ['bar', 'baz']]]),
    } as DeployResult;

    describe('json', () => {
      it('shows replacements when not concise', async () => {
        const formatter = new DeployResultFormatter(deployResultSuccessWithReplacements, { verbose: true });
        const json = await formatter.getJson();
        assert('replacements' in json && json.replacements);
        expect(json.replacements).to.deep.equal({ foo: ['bar', 'baz'] });
      });
      it('no replacements when concise', () => {
        const formatter = new DeployResultFormatter(deployResultSuccessWithReplacements, { concise: true });
        const json = formatter.getJson();
        expect(json).to.not.have.property('replacements');
      });
    });
    describe('human', () => {
      let uxStub: sinon.SinonStub;
      beforeEach(() => {
        uxStub = sandbox.stub(process.stdout, 'write');
      });

      const getStdout = () =>
        uxStub
          .getCalls()
          // args are typed as any[]
          // eslint-disable-next-line @typescript-eslint/no-unsafe-return
          .flatMap((call) => call.args)
          .join('\n');

      it('shows replacements when verbose and replacements exist', () => {
        const formatter = new DeployResultFormatter(deployResultSuccessWithReplacements, { verbose: true });
        formatter.display();
        expect(getStdout()).to.include('Metadata Replacements');
        expect(getStdout()).to.include('TEXT REPLACED');
      });

      it('no replacements when verbose but there are none', () => {
        const formatter = new DeployResultFormatter(deployResultSuccess, { verbose: true });
        formatter.display();
        expect(getStdout()).to.not.include('Metadata Replacements');
      });
      it('no replacements when not verbose', () => {
        const formatter = new DeployResultFormatter(deployResultSuccessWithReplacements, { verbose: false });
        formatter.display();
        expect(getStdout()).to.not.include('Metadata Replacements');
      });
      it('no replacements when concise', () => {
        const formatter = new DeployResultFormatter(deployResultSuccessWithReplacements, { concise: true });
        formatter.display();
        expect(getStdout()).to.not.include('Metadata Replacements');
      });
    });
  });
});

describe('output util functions', () => {
  describe('getZipFileSize', () => {
    it('should return correct number of Bytes if 0', () => {
      expect(getZipFileSize(0)).to.equal('0 B');
    });
    it('should return correct number of Bytes', () => {
      expect(getZipFileSize(724)).to.equal('724 B');
    });
    it('should return correct number of KiloBytes', () => {
      expect(getZipFileSize(46_694)).to.equal('45.6 KB');
    });
    it('should return correct number of MegaBytes', () => {
      expect(getZipFileSize(724_992_234)).to.equal('691.41 MB');
    });
    it('should return correct number of GigaBytes', () => {
      expect(getZipFileSize(724_844_993_378)).to.equal('675.06 GB');
    });
  });

  describe('readableTime', () => {
    it('formats like the multi-stage-output timers at each unit boundary', () => {
      const ms = [0, 999, 1000, 2319, 59_999, 60_000, 75_100, 3_599_999, 3_600_000, 3_725_000];
      expect(ms.map(readableTime)).to.deep.equal([
        '0ms',
        '999ms',
        '1.00s',
        '2.31s',
        '59.99s',
        '1m 0.00s',
        '1m 15.10s',
        '59m 59.99s',
        '1h 0m',
        '1h 2m',
      ]);
    });
  });
});
