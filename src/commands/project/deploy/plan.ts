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

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import {
  ComponentSetBuilder,
  getPlanSupportedTypes,
  planComponents,
  PlannedComponent,
} from '@salesforce/source-deploy-retrieve';
import { getPackageDirs, getSourceApiVersion } from '../../../utils/project.js';

export type DeployPlanResult = {
  manifest: string;
  components: PlannedComponent[];
};

const exclusiveFlags = ['manifest', 'source-dir', 'metadata'];

export default class DeployPlan extends SfCommand<DeployPlanResult> {
  public static readonly summary =
    'Compare local Data Cloud components with the org and write a package.xml of the ones to deploy.';
  public static readonly description =
    'Retrieves each supported component from the org and compares a fingerprint of its .json (not .meta.json) ' +
    'with the local one. Components missing from the org are "create", different ones are "modify". ' +
    'The written package.xml lists only created and modified components; deploy it with ' +
    '"sf project deploy start -x <output-dir>/package.xml", which adds the related components. ' +
    'With no -d, -x or -m, every component in the project is planned.';
  public static readonly examples = [
    '<%= config.bin %> <%= command.id %> --target-org myOrg',
    '<%= config.bin %> <%= command.id %> -d force-app/main/default/d360/dataLakeObjects/myDlo__dll.json --target-org myOrg',
    '<%= config.bin %> <%= command.id %> -m DataLakeObject --target-org myOrg --output-dir plan',
  ];
  public static readonly requiresProject = true;

  public static readonly flags = {
    'source-dir': Flags.string({
      char: 'd',
      summary: 'Changed files or directories to plan (repeatable). A .meta.json path plans its component.',
      multiple: true,
      exclusive: exclusiveFlags.filter((f) => f !== 'source-dir'),
    }),
    manifest: Flags.file({
      char: 'x',
      summary: 'Manifest (package.xml) of components to plan.',
      exists: true,
      exclusive: exclusiveFlags.filter((f) => f !== 'manifest'),
    }),
    metadata: Flags.string({
      char: 'm',
      summary: 'Metadata to plan, for example DataLakeObject or DataLakeObject:myDlo__dll (repeatable).',
      multiple: true,
      exclusive: exclusiveFlags.filter((f) => f !== 'metadata'),
    }),
    'target-org': Flags.requiredOrg(),
    'api-version': Flags.orgApiVersion({ char: 'a' }),
    'output-dir': Flags.directory({
      summary: 'Directory to write package.xml and plan.json to.',
      default: 'plan',
    }),
  };

  public async run(): Promise<DeployPlanResult> {
    const { flags } = await this.parse(DeployPlan);
    const packageDirs = await getPackageDirs();
    const selected = [flags['source-dir'], flags.manifest, flags.metadata].some((f) => f !== undefined);

    const componentSet = await ComponentSetBuilder.build({
      apiversion: flags['api-version'],
      sourceapiversion: await getSourceApiVersion(),
      // A .meta.json sidecar is not a component of its own; plan the component it belongs to.
      sourcepath: selected
        ? flags['source-dir']?.map((p) => p.replace(/\.meta\.json$/, '.json'))
        : packageDirs,
      ...(flags.manifest ? { manifest: { manifestPath: flags.manifest, directoryPaths: packageDirs } } : {}),
      ...(flags.metadata ? { metadata: { metadataEntries: flags.metadata, directoryPaths: packageDirs } } : {}),
      projectDir: this.project!.getPath(),
    });

    // Only the supported types are worth a round trip to the org; report nothing else.
    const supported = new Set(getPlanSupportedTypes());
    const local = componentSet.filter((c) => supported.has(c.type.name));
    local.apiVersion = componentSet.apiVersion;
    local.sourceApiVersion = componentSet.sourceApiVersion;

    this.spinner.start(`Planning ${local.size} component(s) against ${flags['target-org'].getUsername() ?? ''}`);
    const plan = await planComponents({
      componentSet: local,
      usernameOrConnection: flags['target-org'].getConnection(flags['api-version']),
      apiVersion: flags['api-version'],
    });
    this.spinner.stop();

    const outputDir = resolve(flags['output-dir']);
    mkdirSync(outputDir, { recursive: true });
    const manifestPath = join(outputDir, 'package.xml');
    plan.manifest.apiVersion = local.apiVersion;
    plan.manifest.sourceApiVersion = local.sourceApiVersion;
    writeFileSync(manifestPath, await plan.manifest.getPackageXml());
    writeFileSync(join(outputDir, 'plan.json'), JSON.stringify(plan.components, null, 2));

    this.table({
      data: plan.components.map((c) => ({ operation: c.operation, type: c.type, name: c.fullName })),
      title: 'Deploy plan',
    });
    const toDeploy = plan.components.filter((c) => c.operation === 'create' || c.operation === 'modify').length;
    this.log(`${toDeploy} component(s) to deploy. Manifest: ${manifestPath}`);
    return { manifest: manifestPath, components: plan.components };
  }
}
