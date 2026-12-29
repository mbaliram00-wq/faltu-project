import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const apps = ['buyer', 'dark-store', 'delivery', 'picker', 'restaurant'];

// A clean Expo prebuild can restore the template's debug-signed release.
it.each(apps)('%s keeps debug signing confined to debug and disables unsigned releases', (app) => {
  const path = new URL('../apps/' + app + '-mobile/android/app/build.gradle', import.meta.url);
  const gradle = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  expect(gradle).toMatch(/buildTypes\s*\{\s*debug\s*\{\s*signingConfig\s+signingConfigs\.debug\s*\}/);
  expect(gradle.match(/signingConfigs\.debug\b/g)).toHaveLength(1);
  expect(gradle).toMatch(
    /androidComponents\s*\{\s*beforeVariants\(selector\(\)\.withBuildType\(["']release["']\)\)\s*\{\s*(\w+)\s*->\s*\1\.enable\s*=\s*false\s*\}/,
  );
});
