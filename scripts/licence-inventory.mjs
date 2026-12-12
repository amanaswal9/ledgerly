// Writes two files from the dependencies actually installed:
//   docs/third-party-licences.md  the list of packages and their licences
//   shared/licences.json          the full licence texts, shown in Settings
//
// Run with: node scripts/licence-inventory.mjs
// Run it again whenever a dependency is added, removed or updated.
// It reads licence fields from Cargo metadata and from node_modules, so run
// "npm install" first and make sure cargo is on the PATH.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// Licences that may be combined with GPL-3.0-or-later code.
const compatible = [
  "MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "Zlib", "0BSD", "Unicode-3.0",
  "Unicode-DFS-2016", "MPL-2.0", "CC0-1.0", "Unlicense", "OFL-1.1", "BSL-1.0", "blessing",
  "GPL-3.0-or-later", "LGPL-2.1-or-later", "LGPL-3.0-or-later", "CDLA-Permissive-2.0", "BlueOak-1.0.0",
];

// True when at least one licence in an SPDX expression is on the list above.
function isCompatible(expression) {
  const names = expression.replace(/[()]/g, " ").split(/\s+(?:OR|AND|WITH)\s+|\s*\/\s*/i);
  return names.some((name) => compatible.includes(name.trim()));
}

function rustPackages() {
  const raw = execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--manifest-path", join(root, "src-tauri", "Cargo.toml")],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  return JSON.parse(raw)
    .packages.filter((pkg) => pkg.name !== "ledgerly")
    .map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      licence: pkg.license ?? "not stated",
      folder: dirname(pkg.manifest_path),
      // Drops the email address that often follows a name.
      authors: pkg.authors.map((author) => author.replace(/\s*<.*>/, "")).join(", "),
    }));
}

// Walks the production dependency tree starting from package.json.
function npmPackages() {
  const seen = new Map();
  const queue = Object.keys(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies);

  while (queue.length > 0) {
    const name = queue.pop();
    const manifestPath = join(root, "node_modules", name, "package.json");
    if (seen.has(name) || !existsSync(manifestPath)) {
      continue;
    }
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    seen.set(name, {
      name,
      version: manifest.version,
      licence: manifest.license ?? "not stated",
      folder: dirname(manifestPath),
      authors: (typeof manifest.author === "string" ? manifest.author : manifest.author?.name ?? "")
        .replace(/\s*<.*>/, ""),
    });
    queue.push(...Object.keys(manifest.dependencies ?? {}));
  }
  return [...seen.values()];
}

function table(packages) {
  const rows = packages
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
    .map((pkg) => `| ${pkg.name} | ${pkg.version} | ${pkg.licence} |`);
  return ["| Package | Version | Licence |", "| --- | --- | --- |", ...rows].join("\n");
}

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const BSD3 = `Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

// Wording that only appears in the terms themselves, one per licence family.
const TERMS =
  /permission is hereby granted|permission to use, copy|terms and conditions|redistribution and use|mozilla public license|free and unencumbered|sil open font|creative commons|altered source versions|permissive|unicode/i;

// The licence, copying and notice files a package ships with.
function licenceFiles(folder) {
  return readdirSync(folder)
    .filter((name) => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(name))
    .map((name) => join(folder, name))
    .filter((path) => statSync(path).isFile())
    .map((path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n").trim())
    .filter((text) => text.length > 0);
}

// Some packages name a licence but leave the text out. They get the standard
// text of the licence they name, credited to the authors they list.
function standardText(pkg, mozilla) {
  const credit = `Copyright (c) ${pkg.authors || `the ${pkg.name} authors`}`;
  if (/\bMIT\b/.test(pkg.licence)) {
    return `MIT License\n\n${credit}\n\n${MIT}`;
  }
  if (pkg.licence === "BSD-3-Clause") {
    return `BSD 3-Clause License\n\n${credit}\n\n${BSD3}`;
  }
  if (pkg.licence === "MPL-2.0" && mozilla) {
    return mozilla;
  }
  throw new Error(`No licence text for ${pkg.name} (${pkg.licence}). Add one by hand.`);
}

// Groups packages that share the same text, so each text appears once.
function licenceTexts(packages) {
  const mozilla = packages
    .filter((pkg) => pkg.licence === "MPL-2.0")
    .flatMap((pkg) => licenceFiles(pkg.folder))
    .find((text) => text.includes("Mozilla Public License Version 2.0"));

  const groups = new Map();
  for (const pkg of packages) {
    const found = licenceFiles(pkg.folder);
    // A few files only name the licence, so the terms are added after them.
    if (!found.some((text) => TERMS.test(text))) {
      found.push(standardText(pkg, mozilla));
    }
    for (const text of found) {
      const key = text.replace(/\s+/g, " ");
      const group = groups.get(key) ?? { packages: new Set(), text };
      group.packages.add(`${pkg.name} ${pkg.version}`);
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .map((group) => ({
      packages: [...group.packages].sort((a, b) => a.localeCompare(b)),
      // Bold markers and rows of stars are only decoration in plain text.
      text: group.text.replace(/\*{2,}/g, ""),
    }))
    .sort((a, b) => a.packages[0].localeCompare(b.packages[0]));
}

const rust = rustPackages();
const npm = npmPackages();
const flagged = [...rust, ...npm].filter((pkg) => !isCompatible(pkg.licence));

const document = `# Third-party licences

Ledgerly is released under GPL-3.0-or-later. This file lists every package it
is built from and the licence each one declares. It is generated by
\`scripts/licence-inventory.mjs\`; do not edit it by hand.

SQLite itself is in the public domain and is compiled in through rusqlite.
The Instrument Sans typeface is bundled under the SIL Open Font License 1.1.

## Packages needing a manual licence check

${flagged.length === 0 ? "None. Every package declares a licence compatible with GPL-3.0-or-later." : table(flagged)}

## Interface packages (npm), ${npm.length} in total

${table(npm)}

## Backend packages (Cargo, all platforms), ${rust.length} in total

${table(rust)}
`;

writeFileSync(join(root, "docs", "third-party-licences.md"), document);

// Tailwind is a build tool, but part of its stylesheet ends up in the app.
const tailwind = join(root, "node_modules", "tailwindcss");
const texts = licenceTexts([
  ...rust,
  ...npm,
  {
    name: "tailwindcss",
    version: JSON.parse(readFileSync(join(tailwind, "package.json"), "utf8")).version,
    licence: "MIT",
    folder: tailwind,
    authors: "",
  },
]);

// Two parts that neither Cargo nor npm reports.
const rustStandardLibrary = {
  packages: ["Rust standard library"],
  text: standardText({ licence: "MIT", authors: "The Rust Project contributors" }),
};
const androidLibraries = {
  packages: ["AndroidX, Material Components, Kotlin and Jackson (Android app only)"],
  text: texts.find((group) => /^\s*Apache License\s+Version 2\.0/.test(group.text)).text,
};

const own = { packages: ["Ledgerly"], text: readFileSync(join(root, "LICENSE"), "utf8").trim() };
writeFileSync(join(root, "shared", "licences.json"), `${JSON.stringify([own, rustStandardLibrary, androidLibraries, ...texts], null, 1)}\n`);

console.log(`npm ${npm.length}, cargo ${rust.length}, to check ${flagged.length}`);
for (const pkg of flagged) {
  console.log(`  check: ${pkg.name} ${pkg.version} (${pkg.licence})`);
}
