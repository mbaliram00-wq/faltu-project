import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(new URL('./backup-postgres.sh', import.meta.url));

describe('backup-postgres.sh', () => {
  let root;
  let bin;
  let backupDir;
  let uploadLog;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'faltu-backup-test-'));
    bin = join(root, 'bin');
    backupDir = join(root, 'backups');
    uploadLog = join(root, 'uploaded-artifacts.txt');
    await mkdir(bin, { recursive: true });
    await writeFile(
      join(bin, 'pg_dump'),
      '#!/bin/sh\nset -eu\nfile=""\nfor arg in "$@"; do\n  case "$arg" in --file=*) file="$(printf "%s" "$arg" | sed "s/^--file=//")" ;; esac\ndone\n[ -n "$file" ] || exit 9\nprintf "synthetic-dump" > "$file"\n',
      { mode: 0o755 },
    );
    await writeFile(
      join(bin, 'pg_restore'),
      '#!/bin/sh\nset -eu\n[ "$1" = "--list" ] || exit 8\n[ -s "$2" ]\n',
      { mode: 0o755 },
    );
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function run(extraEnv = {}) {
    return spawnSync('bash', [scriptPath], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: bin + ':' + (process.env.PATH || '/usr/bin:/bin'),
        DATABASE_URL: 'postgresql://synthetic.invalid/faltu',
        BACKUP_DIR: backupDir,
        UPLOAD_LOG: uploadLog,
        BACKUP_UPLOAD_CMD: 'printf "%s\\n" "$1" >> "$UPLOAD_LOG"',
        ...extraEnv,
      },
    });
  }

  it('passes artifact paths as upload command $1 and archives regular upload files only', async () => {
    const uploads = join(root, 'uploads');
    await mkdir(join(uploads, 'private-evidence'), { recursive: true });
    await writeFile(join(uploads, 'private-evidence', 'return photo.webp'), 'synthetic-image');
    const outside = join(root, 'outside-secret.txt');
    await writeFile(outside, 'must-not-be-followed');
    await symlink(outside, join(uploads, 'external-link'));

    const result = run({ UPLOAD_DIR: uploads });
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stdout).not.toContain('synthetic.invalid');
    const uploaded = (await readFile(uploadLog, 'utf8')).trim().split('\n');
    expect(uploaded).toHaveLength(2);
    expect(uploaded.map((path) => basename(path)).some((name) => name.endsWith('.dump'))).toBe(true);
    const archivePath = uploaded.find((path) => path.endsWith('.tar.gz'));
    expect(archivePath).toBeTruthy();
    const listing = spawnSync('tar', ['--list', '--gzip', '--file', archivePath], { encoding: 'utf8' });
    expect(listing.status, listing.stderr).toBe(0);
    expect(listing.stdout).toContain('private-evidence/return photo.webp');
    expect(listing.stdout).not.toContain('external-link');
    expect(listing.stdout).not.toContain('outside-secret.txt');
  });

  it('reports omitted uploaded bytes when UPLOAD_DIR is not configured', async () => {
    const result = run();
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stdout).toContain('UPLOAD_DIR not set');
    const uploaded = (await readFile(uploadLog, 'utf8')).trim().split('\n');
    expect(uploaded).toHaveLength(1);
    expect(basename(uploaded[0])).toMatch(/\.dump$/);
  });

  it('fails before dumping when a configured UPLOAD_DIR is missing', async () => {
    const result = run({ UPLOAD_DIR: join(root, 'missing-uploads') });
    expect(result.status).toBe(4);
    expect(result.stderr).toContain('UPLOAD_DIR is configured but is not a directory');
    await expect(readdir(backupDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects identical upload and backup directories before dumping', async () => {
    const shared = join(root, 'shared');
    await mkdir(shared, { recursive: true });
    const result = run({ BACKUP_DIR: shared, UPLOAD_DIR: shared });
    expect(result.status).toBe(4);
    expect(result.stderr).toContain('BACKUP_DIR and UPLOAD_DIR must be different directories');
    expect(result.stdout).not.toContain('creating consistent PostgreSQL dump');
  });

  it('rejects an invalid local retention count', () => {
    const result = run({ BACKUP_KEEP: '0' });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('BACKUP_KEEP must be a positive integer');
  });

  it('fails when the owner upload command fails', () => {
    const result = run({ BACKUP_UPLOAD_CMD: 'exit 7' });
    expect(result.status).toBe(7);
  });
});
