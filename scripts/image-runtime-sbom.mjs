#!/usr/bin/env node
/**
 * Runtime-specific CycloneDX SBOM for a Faltu container image.
 *
 *   node scripts/image-runtime-sbom.mjs \
 *     --image faltu-monolith:final \
 *     --output monolith-sbom.cdx.json \
 *     --source-sha "$GITHUB_SHA" \
 *     --expect express,@prisma/client,sharp,ioredis,pino
 *
 * The production images ship compiled output and no lockfile, so Trivy's
 * Node.js analyzer has nothing to enumerate. This reads the installed
 * node_modules inside the image instead — the actual runtime closure, direct
 * and transitive — and merges it with the image's dpkg database.
 *
 * Provenance is explicit: `faltu:image.digest` is only set when Docker reports
 * a registry manifest digest. A locally built image without a RepoDigest gets
 * `faltu:image.digest.source = unavailable-local-id-only` and its local image
 * ID instead. A local ID is never presented as a manifest digest.
 *
 * Exit codes: 0 ok, 1 missing expected package or invalid SBOM, 2 probe error.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) throw new Error(`unexpected argument ${key}`);
    args[key.slice(2)] = argv[i + 1];
    i += 1;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const image = args.image;
const output = args.output;
if (!image || !output) {
  console.error('usage: image-runtime-sbom.mjs --image <ref> --output <file> [--source-sha <sha>] [--expect a,b]');
  process.exit(2);
}
const sourceSha = args['source-sha'] ?? process.env.GITHUB_SHA ?? 'unknown';
const expected = (args.expect ?? '').split(',').map((v) => v.trim()).filter(Boolean);

function docker(argv, options = {}) {
  return execFileSync('docker', argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
}

let inspected;
try {
  inspected = JSON.parse(docker(['image', 'inspect', image, '--format', '{{json .}}']));
} catch (error) {
  console.error(`cannot inspect image ${image}: ${error.message}`);
  process.exit(2);
}
const imageId = inspected.Id;
// The containerd image store records a locally built image as
// `<name>@sha256:<config digest>`, which is the image ID, not a registry
// manifest digest. Only a digest that differs from the ID is a manifest digest.
const repoDigestRaw = (inspected.RepoDigests ?? [])[0]?.split('@')[1] ?? null;
const repoDigest = repoDigestRaw && repoDigestRaw !== imageId ? repoDigestRaw : null;
const architecture = inspected.Architecture ?? 'unknown';
const ref = repoDigest ?? imageId;

let inventory;
try {
  const probe = readFileSync(resolve(here, 'image-runtime-inventory.cjs'));
  const raw = docker(['run', '--rm', '-i', '--entrypoint', 'node', image, '-'], { input: probe });
  inventory = JSON.parse(raw);
} catch (error) {
  console.error(`cannot read the runtime inventory of ${image}: ${error.message}`);
  process.exit(2);
}

const npmPurl = (name, version) => `pkg:npm/${name.replace('@', '%40')}@${version}`;
const npmRef = (name, version) => `npm:${name}@${version}`;

if (Array.isArray(inventory.errors) && inventory.errors.length) {
  console.error(`malformed manifests inside ${image}:`);
  for (const error of inventory.errors) console.error(`  - ${error}`);
  process.exit(1);
}
if (!Array.isArray(inventory.packages) || inventory.packages.length === 0) {
  console.error(`incomplete inventory for ${image}: no JavaScript packages found`);
  process.exit(1);
}

const jsComponents = inventory.packages.map((pkg) => ({
  type: 'library',
  'bom-ref': npmRef(pkg.name, pkg.version),
  name: pkg.name,
  version: pkg.version,
  purl: npmPurl(pkg.name, pkg.version),
  ...(pkg.license ? { licenses: [{ license: { id: pkg.license } }] } : {}),
  properties: [
    { name: 'faltu:ecosystem', value: 'npm' },
    { name: 'faltu:native', value: pkg.native ? 'true' : 'false' },
    ...pkg.binaries.map((binary) => ({ name: 'faltu:native.binary', value: binary })),
  ],
}));

const osComponents = (inventory.osPackages ?? []).map((pkg) => ({
  type: 'library',
  'bom-ref': `deb:${pkg.name}@${pkg.version}`,
  name: pkg.name,
  version: pkg.version,
  purl: `pkg:deb/debian/${pkg.name}@${pkg.version}${pkg.arch ? `?arch=${pkg.arch}` : ''}`,
  properties: [{ name: 'faltu:ecosystem', value: 'deb' }],
}));

const installedByKey = new Map(inventory.packages.map((pkg) => [npmRef(pkg.name, pkg.version), pkg]));
const directRefs = (inventory.direct ?? [])
  .map((key) => `npm:${key}`)
  .filter((key) => installedByKey.has(key));

const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: {
      components: [{ type: 'application', name: 'faltu-image-runtime-sbom', version: '1.1.0' }],
    },
    component: {
      type: 'container',
      'bom-ref': `image:${ref}`,
      name: image,
      version: ref,
      properties: [
        { name: 'faltu:image.id', value: imageId },
        ...(repoDigest
          ? [{ name: 'faltu:image.digest', value: repoDigest }]
          : []),
        {
          name: 'faltu:image.digest.source',
          value: repoDigest ? 'registry-manifest' : 'unavailable-local-id-only',
        },
        { name: 'faltu:source.sha', value: sourceSha },
        { name: 'faltu:image.architecture', value: architecture },
        { name: 'faltu:runtime.node', value: inventory.node ?? 'unknown' },
        { name: 'faltu:runtime.os', value: inventory.os?.prettyName ?? 'unknown' },
        { name: 'faltu:counts.npm', value: String(jsComponents.length) },
        { name: 'faltu:counts.deb', value: String(osComponents.length) },
        { name: 'faltu:counts.direct', value: String(directRefs.length) },
      ],
    },
  },
  components: [
    ...(inventory.os?.id
      ? [{
        type: 'operating-system',
        'bom-ref': `os:${inventory.os.id}@${inventory.os.versionId}`,
        name: inventory.os.id,
        version: inventory.os.versionId ?? 'unknown',
        description: inventory.os.prettyName,
      }]
      : []),
    ...osComponents,
    ...jsComponents,
  ],
  dependencies: [
    { ref: `image:${ref}`, dependsOn: directRefs },
    ...jsComponents.map((component) => ({ ref: component['bom-ref'], dependsOn: [] })),
  ],
};

function validateBom(candidate) {
  const errors = [];
  if (candidate.bomFormat !== 'CycloneDX') errors.push('bomFormat must be CycloneDX');
  if (candidate.specVersion !== '1.5') errors.push('specVersion must be 1.5');
  const root = candidate.metadata?.component;
  if (!root?.['bom-ref']) errors.push('metadata.component.bom-ref missing');
  if (!Array.isArray(candidate.components) || candidate.components.length === 0) {
    errors.push('components must be a non-empty array');
    return errors;
  }
  const refs = new Set();
  for (const component of candidate.components) {
    if (!component['bom-ref']) errors.push(`component without bom-ref: ${component.name}`);
    else if (refs.has(component['bom-ref'])) errors.push(`duplicate bom-ref: ${component['bom-ref']}`);
    else refs.add(component['bom-ref']);
    if (!component.name) errors.push('component without name');
    if (!component.version) errors.push(`component without version: ${component.name}`);
    if (component.type === 'library' && !/^pkg:(npm|deb)\//.test(component.purl ?? '')) {
      errors.push(`invalid purl: ${component.name} -> ${component.purl}`);
    }
  }
  for (const dep of candidate.dependencies ?? []) {
    if (dep.ref !== `image:${ref}` && !refs.has(dep.ref)) errors.push(`dependency ref not in components: ${dep.ref}`);
    for (const target of dep.dependsOn ?? []) {
      if (!refs.has(target)) errors.push(`dependsOn target not in components: ${target}`);
    }
  }
  const declaredNpm = Number(
    candidate.metadata.component.properties?.find((p) => p.name === 'faltu:counts.npm')?.value,
  );
  const actualNpm = candidate.components.filter((c) => c.purl?.startsWith('pkg:npm/')).length;
  if (declaredNpm !== actualNpm) errors.push(`npm count mismatch: declared ${declaredNpm}, actual ${actualNpm}`);
  return errors;
}

const bomErrors = validateBom(bom);
if (bomErrors.length) {
  console.error(`invalid SBOM for ${image}:`);
  for (const error of bomErrors) console.error(`  - ${error}`);
  process.exit(1);
}

writeFileSync(output, `${JSON.stringify(bom, null, 2)}\n`);

const installed = new Set(inventory.packages.map((pkg) => pkg.name));
const missing = expected.filter((name) => !installed.has(name));
const native = inventory.packages.filter((pkg) => pkg.native);

console.log(`SBOM ${output}`);
console.log(`  image      ${image}`);
console.log(`  image id   ${imageId}`);
console.log(`  digest     ${repoDigest ?? '(none — local image, not a manifest digest)'}`);
console.log(`  source sha ${sourceSha}`);
console.log(`  npm        ${jsComponents.length} packages (${directRefs.length} direct)`);
console.log(`  deb        ${osComponents.length} packages`);
console.log(`  native     ${native.length}: ${native.map((pkg) => `${pkg.name}@${pkg.version}`).join(', ') || 'none'}`);
console.log(`  expected   ${expected.length ? expected.join(', ') : '(none requested)'}`);

if (missing.length) {
  console.error(`MISSING expected JavaScript packages: ${missing.join(', ')}`);
  process.exit(1);
}
