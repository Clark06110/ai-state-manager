# Stage 1: Build
FROM node:22-slim AS builder

RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY package*.json tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
# TODO(temporary): corporate proxy TLS inspection breaks npm's cert chain in this build
# environment. Disabling strict-ssl is a stopgap — replace with the corporate root CA
# (NODE_EXTRA_CA_CERTS / update-ca-certificates) once available.
# node-pty (Windows-only) omitted here too — see src/types/node-pty.d.ts for why the build still type-checks.
RUN npm config set strict-ssl false && npm ci --omit=optional
RUN npm run build

# Stage 2: Runtime
FROM node:22-slim

RUN npm config set strict-ssl false

# Claude Code CLI — auth via `docker compose run --rm -it login`
RUN npm install -g @anthropic-ai/claude-code

# gh/glab — auth via GH_TOKEN / GITLAB_TOKEN env vars (no login step needed, unlike claude).
# glab isn't in Debian's proxy mirror, so it's installed from a pinned GitLab release instead.
RUN apt-get update && apt-get install -y --no-install-recommends curl git gh && rm -rf /var/lib/apt/lists/*
ENV GLAB_VERSION=1.107.0
# -k: same corporate proxy TLS interception as above — see TODO note.
RUN curl -skL -o /tmp/glab.deb \
      "https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/packages/generic/glab/${GLAB_VERSION}/glab_${GLAB_VERSION}_linux_amd64.deb" \
    && dpkg -i /tmp/glab.deb \
    && rm /tmp/glab.deb \
    && glab config set skip_tls_verify true --global

WORKDIR /app

COPY package*.json ./
COPY scripts ./scripts
# node-pty not needed on Linux — direct child_process.spawn handles OAuth creds
RUN npm ci --omit=optional

COPY --from=builder /build/dist ./dist
COPY templates ./templates

# All output files land in /workspace, bind-mounted by the user at launch:
#   docker compose run --rm -v /my/project:/workspace ai-sm run
WORKDIR /workspace
ENTRYPOINT ["node", "/app/dist/index.js"]
CMD ["--help"]
