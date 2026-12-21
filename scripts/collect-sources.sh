#!/usr/bin/env bash
# Supply corresponding source alongside the exact binary release, including submodules.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mkdir -p source-assets vendor/sources
node scripts/download-converter-source.cts
cp vendor/sources/ghostscript-10.08.0.tar.xz source-assets/
git clone --no-checkout https://github.com/ArtifexSoftware/mupdf.git vendor/sources/mupdf
git -C vendor/sources/mupdf checkout --detach 20061bd45183f5a2bff8f43675e4da91e5ac2901
git -C vendor/sources/mupdf submodule update --init --recursive --depth 1
node -e 'const p=require("./vendor/sources/mupdf/platform/wasm/package.json");if(p.version!==require("./package.json").dependencies.mupdf)throw Error("MuPDF source/package mismatch");'
git -C vendor/sources/mupdf submodule status --recursive > source-assets/MUPDF-SOURCE-REVISIONS.txt
tar --exclude='.git' -czf source-assets/mupdf-1.28.1-complete-source.tar.gz -C vendor/sources mupdf
# The native geometry engine's libraries, at the versions native/CMakeLists.txt builds.
mkdir -p vendor/sources/geometry
git clone --depth 1 --branch v3.5.5 https://github.com/elalish/manifold.git vendor/sources/geometry/manifold
test "$(git -C vendor/sources/geometry/manifold rev-parse HEAD)" = 32271a1a999ce721ffaf5ab10e9746ceeb696547
git clone --no-checkout https://github.com/AngusJohnson/Clipper2.git vendor/sources/geometry/Clipper2
git -C vendor/sources/geometry/Clipper2 checkout --detach 46f639177fe418f9689e8ddb74f08a870c71f5b4
tar --exclude='.git' -czf source-assets/geometry-libraries-source.tar.gz -C vendor/sources/geometry manifold Clipper2
git archive --format=tar --prefix=SlotForgeLivery-source/ HEAD | gzip > source-assets/SlotForgeLivery-source.tar.gz
cp docs/BUILDING.md source-assets/BUILDING.md
cd source-assets
sha256sum *.tar.* BUILDING.md MUPDF-SOURCE-REVISIONS.txt > SHA256SUMS-sources.txt
