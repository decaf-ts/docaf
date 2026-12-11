# syntax=docker/dockerfile:1.7

# Docker deliverable for @decaf-ts/docaf.
#
# The default (last) stage is the CLI runtime image. The runtime image contains
# the built docaf package next to the public @decaf-ts/cli binary. `CliWrapper`
# discovers @decaf-ts/docaf as a sibling package under the global node_modules
# scope, so the image exposes `decaf docs ...` without npm-link or a
# project-local install. The package's own `docaf` binary is linked as well.
#
# Build the CLI image:
#   docker build -t decaf-ts/docaf:latest .
# Optional private-registry auth (never baked into a layer):
#   DOCKER_BUILDKIT=1 docker build --secret id=TOKEN,env=NPM_TOKEN -t decaf-ts/docaf:latest .
#
# Build this repository's own docs site (self-hosted proof) and serve it with
# nginx:
#   docker build --target docs-site -t decaf-ts/docaf-docs:local .
#   docker run --rm -p 8080:80 decaf-ts/docaf-docs:local
#
# Or copy the generated static site out of the self-contained docs stage:
#   docker build --target docs -t decaf-ts/docaf-docs:builder .
#   docker create --name docaf-docs decaf-ts/docaf-docs:builder
#   docker cp docaf-docs:/opt/docaf/docs ./docs
#   docker rm docaf-docs

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS builder

ENV CI=true
WORKDIR /opt/docaf

# build-scripts reads git metadata when available and warns when git is absent.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./

# Public registry installs are the default. When the build needs an npm token
# (for example a private mirror), pass it as a BuildKit secret; it is written
# only inside this RUN step and removed before the layer is committed.
RUN --mount=type=secret,id=TOKEN,required=false \
    set -eux; \
    if [ -s /run/secrets/TOKEN ]; then \
      printf '//registry.npmjs.org/:_authToken=%s\n' "$(cat /run/secrets/TOKEN)" > .npmrc; \
    fi; \
    npm ci --legacy-peer-deps --no-audit --no-fund; \
    rm -f .npmrc

COPY tsconfig.json ./
COPY src ./src
COPY bin ./bin
COPY workdocs ./workdocs

RUN npm run build

# Self-contained docs builder: composes README.md and runs docaf's own CLI
# (`bin/docaf.mjs`) over this repository's src/ tree. No host install or
# mounted project is required.
FROM builder AS docs

RUN npm run readme \
    && node ./bin/docaf.mjs build \
      --tsconfig ./tsconfig.json \
      --include "src/**/*.ts" \
      --exclude "**/*.spec.ts" "**/*.test.ts" "**/*.d.ts" \
      --renderer angular \
      --output ./docs \
      --base-href ./ \
      --configuration production \
      --tutorials ./workdocs/tutorials

# Publishable package payload: production dependencies and compiled output
# only. src/, tests/, workdocs/, the docs site, and the dev-only snapshot are
# removed before the runtime stage copies it into the global node_modules scope.
FROM builder AS package

RUN npm prune --omit=dev --legacy-peer-deps --no-audit --no-fund \
    && rm -rf src tests tmp workdocs docs .decaf-docs

# Optional static docs server for local inspection / self-hosting. The nginx
# config serves `/storybook/**` with `Access-Control-Allow-Origin: *` because the
# preview iframe is sandboxed to an opaque origin (GitHub Pages does the same).
FROM nginx:1.27-alpine AS docs-site

COPY --from=docs /opt/docaf/docs /usr/share/nginx/html
COPY deploy/nginx-docs.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
LABEL org.opencontainers.image.title="@decaf-ts/docaf documentation" \
      org.opencontainers.image.description="Self-hosted docaf documentation site" \
      org.opencontainers.image.licenses="MIT"

FROM node:${NODE_VERSION}-bookworm-slim AS runtime

ARG DECAF_CLI_VERSION=0.14.1
ARG DECAF_UTILS_VERSION=2.3.0

# @decaf-ts/utils is installed explicitly so the CLI's slogans/credentials
# runtime and this project's dev toolchain agree on one version.
RUN npm install -g --no-audit --no-fund \
      "@decaf-ts/cli@${DECAF_CLI_VERSION}" \
      "@decaf-ts/utils@${DECAF_UTILS_VERSION}" \
    && npm cache clean --force

# A real directory (not a symlink) so CliWrapper's sibling-package crawl sees
# it. The package ships its own pruned node_modules, including the Angular
# renderer toolchain that `decaf docs build` reuses.
COPY --from=package /opt/docaf /usr/local/lib/node_modules/@decaf-ts/docaf

# Expose the package's own direct entrypoint too: `docaf build ...` and
# `decaf docs build ...` both work in this image.
RUN chmod +x /usr/local/lib/node_modules/@decaf-ts/docaf/bin/docaf.mjs \
    && ln -sf /usr/local/lib/node_modules/@decaf-ts/docaf/bin/docaf.mjs /usr/local/bin/docaf

ENV NODE_ENV=production \
    CI=true \
    NG_CLI_ANALYTICS=false

USER node

WORKDIR /workspace

# `docker run <image> build --output ...` => `decaf docs build --output ...`
ENTRYPOINT ["decaf", "docs"]

LABEL org.opencontainers.image.title="@decaf-ts/docaf" \
      org.opencontainers.image.description="Decaf documentation generator CLI (decaf docs build/snapshot/init)" \
      org.opencontainers.image.licenses="MIT"
