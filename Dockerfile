ARG NODE_IMAGE=node:20-alpine
FROM ${NODE_IMAGE}

WORKDIR /app

ENV NODE_ENV=production
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable

COPY package.json pnpm-workspace.yaml tsconfig.json pnpm-lock.yaml* ./
COPY src ./src

RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile || pnpm install
RUN pnpm build
RUN pnpm prune --prod

EXPOSE 3000
CMD ["node", "dist/index.js"]
